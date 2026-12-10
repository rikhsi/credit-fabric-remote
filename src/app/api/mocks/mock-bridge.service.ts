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
const MOCK_MY_ID_REQUEST_ID = 'mock-my-id-request';

/**
 * Stands in for the native `window.Bridge` when `environment.mock` is on:
 * `signBase64File` is emulated by posting the `onSigned` window message back after a delay,
 * `confirmWithMyId` — by posting `PENDING` and then `APPROVED`.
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

  public override confirmWithMyId(): void {
    setTimeout(() => postMyIdResult('PENDING'), MOCK_DELAY_MS);
    setTimeout(() => postMyIdResult('APPROVED'), MOCK_SIGN_DELAY_MS);
  }
}

function postMyIdResult(requestStatus: MyIdRequestStatus): void {
  const message: NativeTargetEvent<NativeMyIdResult> = {
    target: environment.projectTag,
    eventName: NativeTargetEventName.ConfirmWithMyId,
    payload: {
      status: 'success',
      requestId: MOCK_MY_ID_REQUEST_ID,
      requestStatus,
    },
  };

  window.postMessage(message, window.location.origin);
}
