import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import {
  MyIdOtpSentResult,
  MyIdOtpValidatePayload,
  MyIdOtpValidateResult,
  MyIdResultPayload,
  MyIdResultResult,
  OnlineSigningResultPayload,
  OnlineSigningResultResult,
  SigningDocumentContentResult,
  SigningDocumentsResult,
} from '@api/models/los/signing-document';
import { SHOW_ERROR_NOTIFICATION } from '@app/constants/base';

/** MyID signing errors are business results (`code`) shown by the signing screen itself. */
const quietErrors = () => ({ context: new HttpContext().set(SHOW_ERROR_NOTIFICATION, false) });

@Injectable({
  providedIn: 'root',
})
export class SignedDocumentApiService {
  constructor(private http: HttpClient) {}

  public getSigningDocuments$(): Observable<SigningDocumentsResult> {
    return this.http.get<SigningDocumentsResult>('credit-applications/signing-documents');
  }

  public getSigningDocumentContent$(applicationId: string, documentId: string): Observable<SigningDocumentContentResult> {
    return this.http.get<SigningDocumentContentResult>(`credit-applications/${applicationId}/signing-documents/${documentId}/content`);
  }

  public sendOnlineSigningResult$(
    applicationId: string,
    documentId: string,
    payload: OnlineSigningResultPayload,
  ): Observable<OnlineSigningResultResult> {
    return this.http.post<OnlineSigningResultResult>(
      `credit-applications/${applicationId}/documents/${documentId}/online-signing-results`,
      payload,
    );
  }

  /** 4.1 — MyID answer from ДБО; sends the OTP when MyID is approved and the user is a signer. */
  public sendMyIdResult$(applicationId: string, documentId: string, payload: MyIdResultPayload): Observable<MyIdResultResult> {
    return this.http.post<MyIdResultResult>(
      `credit-applications/${applicationId}/documents/${documentId}/myid-result`,
      payload,
      quietErrors(),
    );
  }

  /** 4.2 — send the code once more, by `requestId` of the MyID request. */
  public resendMyIdOtp$(requestId: string): Observable<MyIdOtpSentResult> {
    return this.http.post<MyIdOtpSentResult>(`credit-applications/myid-requests/${requestId}/otp-resend`, {}, quietErrors());
  }

  /** 4.3 — check the code and sign the document for this signer. */
  public validateMyIdOtp$(requestId: string, payload: MyIdOtpValidatePayload): Observable<MyIdOtpValidateResult> {
    return this.http.post<MyIdOtpValidateResult>(`credit-applications/myid-requests/${requestId}/otp-validate`, payload, quietErrors());
  }
}
