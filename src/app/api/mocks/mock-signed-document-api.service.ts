import { HttpErrorResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, switchMap, throwError, timer } from 'rxjs';
import { MOCK_DELAY_MS, mockOf } from './mock-delay';
import { MOCK_SIGNING_DOCUMENT_CONTENT_BASE64, MOCK_SIGNING_DOCUMENTS } from './signing-documents.mock';
import {
  MyIdOtpSentResult,
  MyIdOtpValidatePayload,
  MyIdOtpValidateResult,
  MyIdResultPayload,
  MyIdResultResult,
  MyIdSigningError,
  MyIdSigningErrorCode,
  OnlineSigningResultPayload,
  OnlineSigningResultResult,
  SigningDocumentContentResult,
  SigningDocumentItem,
  SigningDocumentsResult,
} from '@api/models/los/signing-document';

/** Typing this code in the OTP screen emulates a wrong code (422 → 423 after 3 tries). */
const MOCK_WRONG_OTP = '000000';
const MOCK_OTP_CHECKS = 3;
const MOCK_RESEND_DELAY_SEC = 60;
const MOCK_OTP_TTL_SEC = 180;

interface MockSigningRequest {
  applicationId: string;
  documentId: string;
  signerPinfl: string;
  phoneNumber: string;
  checksLeft: number;
}

@Injectable()
export class MockSignedDocumentApiService {
  /** MyID requests by `requestId`, like `document_signing_request` on the back. */
  private readonly requests = new Map<string, MockSigningRequest>();

  public getSigningDocuments$(): Observable<SigningDocumentsResult> {
    return mockOf(MOCK_SIGNING_DOCUMENTS);
  }

  public getSigningDocumentContent$(applicationId: string, documentId: string): Observable<SigningDocumentContentResult> {
    if (!findMockDocument(applicationId, documentId)) {
      return mockError(404, { code: MyIdSigningErrorCode.DocumentNotFound, message: `Mock signing document ${documentId} not found` });
    }

    return mockOf({
      code: '0',
      contentBase64: MOCK_SIGNING_DOCUMENT_CONTENT_BASE64,
      documentId,
      message: 'OK',
      requestId: `mock-content-${documentId}`,
    });
  }

  public sendOnlineSigningResult$(
    applicationId: string,
    documentId: string,
    payload: OnlineSigningResultPayload,
  ): Observable<OnlineSigningResultResult> {
    removeMockDocument(applicationId, documentId);

    return mockOf({
      code: '0',
      message: 'Signed document stored (mock)',
      requestId: `mock-signing-result-${documentId}`,
      status: payload.status,
      storedAt: new Date().toISOString(),
    });
  }

  public sendMyIdResult$(applicationId: string, documentId: string, payload: MyIdResultPayload): Observable<MyIdResultResult> {
    const { requestId, status, requestStatus } = payload.myId;

    if (this.requests.has(requestId)) {
      return mockError(409, { code: MyIdSigningErrorCode.MyIdRequestReused });
    }

    const document = findMockDocument(applicationId, documentId);

    if (!document) {
      return mockError(404, { code: MyIdSigningErrorCode.DocumentNotFound });
    }

    if (status !== 'success' || requestStatus !== 'APPROVED') {
      return mockOf<MyIdResultResult>({ requestId, status: 'REJECTED', rejectReason: 'MYID_NOT_APPROVED' });
    }

    const signer = document.signers.find((item) => item.pinfl === payload.signerPinfl);

    if (!signer) {
      return mockOf<MyIdResultResult>({ requestId, status: 'REJECTED', rejectReason: 'MYID_NOT_SIGNER' });
    }

    if (signer.status === 'SIGNED') {
      return mockOf<MyIdResultResult>({ requestId, status: 'REJECTED', rejectReason: 'ALREADY_SIGNED_BY_SIGNER' });
    }

    this.requests.set(requestId, {
      applicationId,
      documentId,
      signerPinfl: payload.signerPinfl,
      phoneNumber: payload.phoneNumber,
      checksLeft: MOCK_OTP_CHECKS,
    });

    return mockOf<MyIdResultResult>(buildOtpSent(requestId, documentId, payload.phoneNumber));
  }

  public resendMyIdOtp$(requestId: string): Observable<MyIdOtpSentResult> {
    const request = this.requests.get(requestId);

    if (!request) {
      return mockError(404, { code: MyIdSigningErrorCode.SigningRequestNotFound });
    }

    request.checksLeft = MOCK_OTP_CHECKS;

    return mockOf(buildOtpSent(requestId, request.documentId, request.phoneNumber));
  }

  public validateMyIdOtp$(requestId: string, payload: MyIdOtpValidatePayload): Observable<MyIdOtpValidateResult> {
    const request = this.requests.get(requestId);

    if (!request) {
      return mockError(404, { code: MyIdSigningErrorCode.SigningRequestNotFound });
    }

    if (payload.otpCode === MOCK_WRONG_OTP) {
      request.checksLeft -= 1;

      if (request.checksLeft <= 0) {
        this.requests.delete(requestId);

        return mockError(423, { code: MyIdSigningErrorCode.OtpAttemptsExceeded });
      }

      return mockError(422, { code: MyIdSigningErrorCode.OtpInvalid, otpChecksLeft: request.checksLeft });
    }

    this.requests.delete(requestId);

    const documentSigningStatus = signMockDocument(request);

    return mockOf<MyIdOtpValidateResult>({
      requestId,
      status: 'SIGNED',
      documentId: request.documentId,
      signedAt: new Date().toISOString(),
      documentSigningStatus,
    });
  }
}

function findMockDocument(applicationId: string, documentId: string): SigningDocumentItem | undefined {
  const application = MOCK_SIGNING_DOCUMENTS.applications.find((item) => item.applicationId === applicationId);

  return application?.documents.find((item) => item.documentId === documentId);
}

/** Fully signed document leaves the "to sign" list; drop empty applications as well. */
function removeMockDocument(applicationId: string, documentId: string): void {
  MOCK_SIGNING_DOCUMENTS.applications = MOCK_SIGNING_DOCUMENTS.applications
    .map((application) =>
      application.applicationId === applicationId
        ? { ...application, documents: application.documents.filter((item) => item.documentId !== documentId) }
        : application,
    )
    .filter((application) => application.documents.length > 0);
}

/** Marks the signer as signed; the document is SIGNED once every signer signed. */
function signMockDocument(request: MockSigningRequest): 'SIGNED' | 'PARTIALLY_SIGNED' {
  const document = findMockDocument(request.applicationId, request.documentId);

  if (!document) {
    return 'SIGNED';
  }

  const signedAt = new Date().toISOString();

  document.signers = document.signers.map((signer) =>
    signer.pinfl === request.signerPinfl ? { ...signer, status: 'SIGNED', signedAt, signingType: 'MY_ID' } : signer,
  );

  if (document.signers.every((signer) => signer.status === 'SIGNED')) {
    removeMockDocument(request.applicationId, request.documentId);

    return 'SIGNED';
  }

  document.signingStatus = 'PARTIALLY_SIGNED';

  return 'PARTIALLY_SIGNED';
}

function buildOtpSent(requestId: string, documentId: string, phoneNumber: string): MyIdOtpSentResult {
  const now = Date.now();

  return {
    requestId,
    documentId,
    status: 'OTP_SENT',
    maskedPhone: maskPhone(phoneNumber),
    otpExpiresAt: new Date(now + MOCK_OTP_TTL_SEC * 1000).toISOString(),
    resendAvailableAt: new Date(now + MOCK_RESEND_DELAY_SEC * 1000).toISOString(),
  };
}

/** `998901234567` → `+99890***4567`, like the back does. */
function maskPhone(phoneNumber: string): string {
  return phoneNumber.length === 12 ? `+${phoneNumber.slice(0, 5)}***${phoneNumber.slice(8)}` : phoneNumber;
}

function mockError(status: number, error: MyIdSigningError): Observable<never> {
  return timer(MOCK_DELAY_MS).pipe(
    switchMap(() => throwError(() => new HttpErrorResponse({ status, error: { requestId: 'mock-request', ...error } }))),
  );
}
