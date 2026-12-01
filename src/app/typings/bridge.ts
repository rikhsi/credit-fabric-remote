import { OnlineSigningResultSigner, SigningDocumentItem } from '@api/models/los/signing-document';

export interface NativeEvent<T> {
  event: string;
  data: NativeEventData<T>;
}

export interface NativeEventData<T> {
  event_name: string;
  status: string;
  data: T;
}

/** Native callback `event_name` values handled by `BridgeService`. */
export const NativeEventName = {
  TokenRefresh: 'onTokenRefresh',
  ChangeTheme: 'onChangeTheme',
  Signed: 'onSigned',
} as const;

/**
 * Payload for `Bridge.signBase64File` — passed to native as a JSON string.
 * Document meta from `credit-applications/signing-documents` plus the file itself
 * (clean base64, without the `data:application/pdf;base64,` prefix).
 */
export interface NativeSignRequest extends SigningDocumentItem {
  contentBase64: string;
}

/** Data native sends back after `signBase64File` (`event_name: 'onSigned'`). */
export interface NativeSignedData {
  signedPdfBase64: string;
  completedAt?: string;
  confirmationMethods?: string;
  status?: string;
  signers?: OnlineSigningResultSigner[];
}
