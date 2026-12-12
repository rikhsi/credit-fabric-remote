import { NativeMyIdResult } from '@app/typings/bridge';

/** Signing method from `signingTypes`: `MY_ID` = MyID + OTP, `EDS` = digital signature (switched off for now). */
export const SigningType = {
  MyId: 'MY_ID',
  Eds: 'EDS',
} as const;

/** Whole document: the list only returns `NOT_SIGNED` and `PARTIALLY_SIGNED`. */
export type DocumentSigningStatus = 'NOT_SIGNED' | 'PARTIALLY_SIGNED' | 'SIGNED';

export type SignerSigningStatus = 'NOT_SIGNED' | 'SIGNED';

/** GET credit-applications/signing-documents */
export interface SigningDocumentSigner {
  pinfl: string;
  /** FOUNDER, DIRECTOR, INDIVIDUAL_ENTREPRENEUR, GUARANTOR. */
  role: string;
  status?: SignerSigningStatus;
  signedAt?: string | null;
  signingType?: string | null;
}

export interface SigningDocumentItem {
  documentId: string;
  documentName: string;
  documentType: string;
  signers: SigningDocumentSigner[];
  signingTypes: string[];
  signingStatus?: DocumentSigningStatus;
  signedAt?: string | null;
}

export interface SigningDocumentsApplication {
  applicationId: string;
  applicationNumber: string;
  documents: SigningDocumentItem[];
}

export interface SigningDocumentsOrganization {
  inn: string;
  pinfl: string;
}

export interface SigningDocumentsResult {
  applications: SigningDocumentsApplication[];
  code: string;
  message: string;
  organization: SigningDocumentsOrganization;
  requestId: string;
}

/** GET credit-applications/{applicationId}/signing-documents/{documentId}/content */
export interface SigningDocumentContentResult {
  code: string;
  contentBase64: string;
  documentId: string;
  message: string;
  requestId: string;
}

/** POST credit-applications/{applicationId}/documents/{document_Id}/online-signing-results */
export interface OnlineSigningResultSigner {
  confirmationMethods: string;
  pinfl: string;
  role: string;
  signedAt: string;
  status: string;
}

export interface OnlineSigningResultPayload {
  completedAt: string;
  signedPdfBase64: string;
  signers: OnlineSigningResultSigner[];
  status: string;
}

export interface OnlineSigningResultResult {
  code: string;
  message: string;
  requestId: string;
  status: string;
  storedAt: string;
}

/** POST credit-applications/{applicationId}/documents/{documentId}/myid-result (4.1) */
export interface MyIdResultPayload {
  /** `998XXXXXXXXX`, from `getUserInfo().phone`. */
  phoneNumber: string;
  /** From `getUserInfo().pinfl`. */
  signerPinfl: string;
  /** Payload of the bridge `confirmWithMyId` event as is. */
  myId: NativeMyIdResult;
}

/** 4.1 / 4.2: the code was sent. */
export interface MyIdOtpSentResult {
  requestId: string;
  documentId: string;
  status: 'OTP_SENT';
  maskedPhone: string;
  otpExpiresAt: string;
  resendAvailableAt: string;
}

export type MyIdRejectReason = 'MYID_NOT_APPROVED' | 'MYID_NOT_SIGNER' | 'ALREADY_SIGNED_BY_SIGNER';

/** 4.1: MyID not approved or the person can't sign this document — no code sent. */
export interface MyIdRejectedResult {
  requestId: string;
  status: 'REJECTED';
  rejectReason: MyIdRejectReason;
}

export type MyIdResultResult = MyIdOtpSentResult | MyIdRejectedResult;

/** POST credit-applications/myid-requests/{requestId}/otp-validate (4.3) */
export interface MyIdOtpValidatePayload {
  otpCode: string;
}

export interface MyIdOtpValidateResult {
  requestId: string;
  status: 'SIGNED';
  documentId: string;
  signedAt: string;
  /** `SIGNED` — every signer signed; `PARTIALLY_SIGNED` — waiting for the others. */
  documentSigningStatus: Exclude<DocumentSigningStatus, 'NOT_SIGNED'>;
}

/** Error body of 4.1–4.3: HTTP code + `{ code, message, requestId }`. */
export interface MyIdSigningError {
  code: string;
  message?: string;
  /** Request id for logs (header `requestId`), not the MyID `requestId`. */
  requestId?: string;
  /** 422 OTP_INVALID. */
  otpChecksLeft?: number;
  /** 429 OTP_RESEND_TOO_EARLY. */
  resendAvailableAt?: string;
}

/** `code` values of `MyIdSigningError` the front reacts to. */
export const MyIdSigningErrorCode = {
  DocumentNotFound: 'DOCUMENT_NOT_FOUND',
  DocumentNotAvailable: 'DOCUMENT_NOT_AVAILABLE',
  DocumentReplacedOrCancelled: 'DOCUMENT_REPLACED_OR_CANCELLED',
  MyIdRequestReused: 'MYID_REQUEST_REUSED',
  SmsNotSent: 'SMS_NOT_SENT',
  SigningRequestNotFound: 'SIGNING_REQUEST_NOT_FOUND',
  SigningRequestExpired: 'SIGNING_REQUEST_EXPIRED',
  WrongStatus: 'WRONG_STATUS',
  OtpInvalid: 'OTP_INVALID',
  OtpExpired: 'OTP_EXPIRED',
  OtpAttemptsExceeded: 'OTP_ATTEMPTS_EXCEEDED',
  OtpResendTooEarly: 'OTP_RESEND_TOO_EARLY',
  OtpResendLimitExceeded: 'OTP_RESEND_LIMIT_EXCEEDED',
} as const;
