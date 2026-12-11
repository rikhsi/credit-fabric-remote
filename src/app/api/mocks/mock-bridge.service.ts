import { Injectable } from '@angular/core';
import { MOCK_DELAY_MS } from './mock-delay';
import { environment } from 'src/environments/development';
import {
  MyIdRequestStatus,
  NativeEvent,
  NativeEventName,
  NativeMyIdResult,
  NativeSignedData,
  NativeSignRequest,
  NativeTargetEvent,
  NativeTargetEventName,
} from '@app/typings/bridge';
import { BridgeService } from '@core/services/bridge.service';

const MOCK_SIGN_DELAY_MS = MOCK_DELAY_MS * 4;

/**
 * Stands in for the native `window.Bridge` when `environment.mock` is on:
 * `signBase64File` is emulated by posting the `onSigned` window message back after a delay,
 * `confirmWithMyId` — by posting one `APPROVED` event.
 */
@Injectable()
export class MockBridgeService extends BridgeService {
  public override hasBridge(): boolean {
    return true;
  }

  public override onSignClick(request: NativeSignRequest): void {
    const signedPdfBase64 = request.contentBase64;

    const message: NativeEvent<NativeSignedData> = {
      event: environment.projectTag,
      data: {
        event_name: NativeEventName.Signed,
        status: 'success',
        data: {
          signedPdfBase64,
          completedAt: new Date().toISOString(),
          confirmationMethods: 'MOCK',
        },
      },
    };

    setTimeout(() => window.postMessage(message, window.location.origin), MOCK_SIGN_DELAY_MS);
  }

  /** ДБО answers once after MyID, every time with a new `requestId`. */
  public override confirmWithMyId(): void {
    setTimeout(() => postMyIdResult('APPROVED'), MOCK_SIGN_DELAY_MS);
  }
}

let mockMyIdRequestCount = 0;

function postMyIdResult(requestStatus: MyIdRequestStatus): void {
  mockMyIdRequestCount += 1;

  const message: NativeTargetEvent<NativeMyIdResult> = {
    target: environment.projectTag,
    eventName: NativeTargetEventName.ConfirmWithMyId,
    payload: {
      status: 'success',
      requestId: `mock-my-id-request-${Date.now()}-${mockMyIdRequestCount}`,
      requestStatus,
    },
  };

  window.postMessage(message, window.location.origin);
}
