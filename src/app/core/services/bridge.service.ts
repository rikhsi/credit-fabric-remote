import { inject, Injectable } from '@angular/core';
import { NzSafeAny } from 'ng-zorro-antd/core/types';
import { Observable, Subject } from 'rxjs';
import { environment } from 'src/environments/development';
import { UserItem } from '@api/models/base';
import {
  NativeEvent,
  NativeEventData,
  NativeEventName,
  NativeMyIdResult,
  NativeSignedData,
  NativeSignRequest,
  NativeTargetEvent,
  NativeTargetEventName,
} from '@app/typings/bridge';
import { TokenRefreshService } from '@core/services/token-refresh.service';
import { ToastService } from '@core/services/toast.service';
import { normalizePhoneNumber } from '@shared/utils/phone';

@Injectable({
  providedIn: 'root',
})
export class BridgeService {
  private readonly toast = inject(ToastService);
  private readonly tokenRefreshService = inject(TokenRefreshService);

  private readonly signedSubject = new Subject<NativeEventData<NativeSignedData>>();
  /** Emits once native finishes (or fails) signing started by `onSignClick`. */
  public readonly signed$: Observable<NativeEventData<NativeSignedData>> = this.signedSubject.asObservable();

  private readonly myIdSubject = new Subject<NativeMyIdResult>();
  /** Emits every MyID status native reports after `confirmWithMyId` (PENDING → APPROVED / EXPIRED). */
  public readonly myIdResult$: Observable<NativeMyIdResult> = this.myIdSubject.asObservable();

  private listenerInitialized = false;

  private get windowRef() {
    return window as NzSafeAny;
  }

  private get bridge() {
    return this.windowRef?.Bridge;
  }

  public hasBridge(): boolean {
    return Boolean(this.bridge);
  }

  public onCloseClick(): void {
    if (this.bridge) {
      this.bridge.close();
    }
  }

  /** Native gets one JSON string: document meta + `contentBase64` (see `NativeSignRequest`). */
  public onSignClick(request: NativeSignRequest): void {
    if (this.bridge) {
      this.bridge.signBase64File(JSON.stringify(request), environment.projectTag);
    }
  }

  /** Starts MyID confirmation in native. Returns nothing: the result comes to `myIdResult$`. */
  public confirmWithMyId(): void {
    console.log('[Bridge] confirmWithMyId → call', { hasBridge: this.hasBridge() });

    if (this.bridge) {
      this.bridge.confirmWithMyId();
    }
  }

  public refreshToken(): void {
    if (this.bridge) {
      this.bridge.onTokenExpired();
    }
  }

  public getUserInfo(): UserItem | null {
    if (this.bridge) {
      const raw = this.bridge.getUserInfo();

      try {
        const parsed = JSON.parse(raw) as UserItem;

        console.log(parsed);

        return {
          ...parsed,
          phone: normalizePhoneNumber(parsed.phone),
        };
      } catch {
        return null;
      }
    }

    return null;
  }

  public initSignListener(): void {
    if (this.listenerInitialized) {
      return;
    }

    this.listenerInitialized = true;
    window.addEventListener('message', this.onWindowMessage);
  }

  private readonly onWindowMessage = (event: MessageEvent<unknown>): void => {
    // Raw data as native posted it — to see the real shape ДБО sends back.
    console.log('[Bridge] message ← raw', event.data);

    const message = parseNativeMessage(event.data);

    if (isTargetEvent(message, NativeTargetEventName.ConfirmWithMyId)) {
      console.log('[Bridge] confirmWithMyId ← result', message.payload);
      this.myIdSubject.next(message.payload as NativeMyIdResult);
      return;
    }

    const payload = message as NativeEvent<NzSafeAny> | null;

    if (payload?.event !== environment.projectTag) {
      return;
    }

    const eventName = payload.data?.event_name;

    if (eventName === NativeEventName.TokenRefresh) {
      this.tokenRefreshService.completeRefresh(isTokenRefreshSuccess(payload.data?.status));
      return;
    }

    if (eventName === NativeEventName.Signed) {
      this.signedSubject.next(payload.data as NativeEventData<NativeSignedData>);
      return;
    }

    if (eventName === NativeEventName.ChangeTheme) {
      this.toast.success(payload.event, payload.data.event_name);
      return;
    }

    this.toast.success(payload.event, payload.data.event_name);
  };
}

/** Native may post either an object or its JSON string. */
function parseNativeMessage(data: unknown): unknown {
  if (typeof data !== 'string') {
    return data;
  }

  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
}

/** `{ target: projectTag, eventName, payload }` addressed to this webview. */
function isTargetEvent(message: unknown, eventName: string): message is NativeTargetEvent<unknown> {
  if (typeof message !== 'object' || message === null) {
    return false;
  }

  const candidate = message as Partial<NativeTargetEvent<unknown>>;

  return candidate.target === environment.projectTag && candidate.eventName === eventName;
}

function isTokenRefreshSuccess(status: unknown): boolean {
  if (status == null || status === '') {
    return true;
  }

  if (typeof status === 'boolean') {
    return status;
  }

  const normalized = String(status).trim().toLowerCase();

  return normalized === 'success' || normalized === 'ok' || normalized === 'true';
}
