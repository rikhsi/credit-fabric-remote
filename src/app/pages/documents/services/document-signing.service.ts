import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { findOwnSigner, isMyIdSigning } from '../utils';
import { SigningDocumentsService } from './signing-documents.service';
import { SignedDocumentApiService } from '@api/controllers/los';
import {
  MyIdOtpSentResult,
  MyIdOtpValidateResult,
  MyIdRejectReason,
  MyIdResultResult,
  MyIdSigningError,
  MyIdSigningErrorCode,
  SigningDocumentItem,
} from '@api/models/los/signing-document';
import { NativeMyIdResult } from '@app/typings/bridge';
import { AuthService } from '@core/services/auth.service';
import { BridgeService } from '@core/services/bridge.service';
import { toUzFullPhoneDigits } from '@shared/utils/phone';
import { environment } from 'src/environments/development';

/**
 * - `idle` — the document is shown, «Подписать» is available;
 * - `myId` — waiting for the `confirmWithMyId` answer from ДБО;
 * - `checking` — the MyID answer is being sent to the back (4.1);
 * - `otp` — code entry (4.2 / 4.3);
 * - `notice` — the flow stopped with a text (rejected / error);
 * - `done` — the signature was accepted.
 */
export type SigningStep = 'idle' | 'myId' | 'checking' | 'otp' | 'notice' | 'done';

/** What the notice button does: run MyID once more or leave the document. */
export type SigningNoticeAction = 'restart' | 'back';

export interface SigningNotice {
  /** Key under `documents.signing.notice`. */
  key: string;
  action: SigningNoticeAction;
}

export interface SigningOtpState {
  requestId: string;
  /** `null` when the first SMS was not sent (502 SMS_NOT_SENT). */
  maskedPhone: string | null;
  /** `null` — resend is available right away. */
  resendAvailableAt: string | null;
}

export interface SigningOtpError {
  /** Key under `documents.signing.otp.error`. */
  key: string;
  count?: number;
}

export type SigningResult = MyIdOtpValidateResult['documentSigningStatus'];

const REJECT_NOTICES: Record<MyIdRejectReason, SigningNotice> = {
  MYID_NOT_APPROVED: { key: 'myid_not_approved', action: 'restart' },
  MYID_NOT_SIGNER: { key: 'not_signer', action: 'back' },
  ALREADY_SIGNED_BY_SIGNER: { key: 'already_signed', action: 'back' },
};

/** The request lives 15 minutes / the code was blocked — only a new MyID helps. */
const RESTART_CODES = new Set<string>([
  MyIdSigningErrorCode.SigningRequestExpired,
  MyIdSigningErrorCode.SigningRequestNotFound,
  MyIdSigningErrorCode.WrongStatus,
  MyIdSigningErrorCode.OtpAttemptsExceeded,
  MyIdSigningErrorCode.OtpResendLimitExceeded,
  MyIdSigningErrorCode.MyIdRequestReused,
]);

/** The document can't be signed any more: removed, replaced or cancelled by the bank. */
const UNAVAILABLE_CODES = new Set<string>([
  MyIdSigningErrorCode.DocumentNotFound,
  MyIdSigningErrorCode.DocumentNotAvailable,
  MyIdSigningErrorCode.DocumentReplacedOrCancelled,
]);

/**
 * Signing one document with MyID + SMS code (RP-3071, RP-3073).
 * Provided by the document page, so every opened document starts from `idle`.
 */
@Injectable()
export class DocumentSigningService {
  private readonly api = inject(SignedDocumentApiService);
  private readonly bridge = inject(BridgeService);
  private readonly authService = inject(AuthService);
  private readonly signingDocumentsService = inject(SigningDocumentsService);
  private readonly destroyRef = inject(DestroyRef);

  public readonly step = signal<SigningStep>('idle');
  public readonly notice = signal<SigningNotice | null>(null);
  public readonly otp = signal<SigningOtpState | null>(null);
  public readonly otpError = signal<SigningOtpError | null>(null);
  /** 4.2 / 4.3 in progress. */
  public readonly isOtpLoading = signal<boolean>(false);
  public readonly result = signal<SigningResult | null>(null);

  private applicationId = '';
  private documentId = '';

  constructor() {
    this.bridge.myIdResult$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((result) => this.onMyIdResult(result));
  }

  /**
   * «Подписать»: checks that the user is a signer who hasn't signed yet, then asks ДБО for MyID.
   * The signer check by PINFL runs only with `environment.signing.checkSignerPinfl`; the back checks it in 4.1 anyway.
   */
  public start(applicationId: string, documentId: string, document: SigningDocumentItem | null): void {
    if (this.step() === 'myId' || this.step() === 'checking') {
      return;
    }

    this.applicationId = applicationId;
    this.documentId = documentId;

    const notice = this.checkSigner(document);

    if (notice) {
      this.showNotice(notice);
      return;
    }

    this.requestMyId();
  }

  /** «Начать заново» — a new MyID confirmation for the same document. */
  public restart(): void {
    if (!this.applicationId || !this.documentId) {
      return;
    }

    this.requestMyId();
  }

  /** Back to the document (cancel on the code screen / close the notice). */
  public reset(): void {
    this.step.set('idle');
    this.notice.set(null);
    this.otp.set(null);
    this.otpError.set(null);
    this.isOtpLoading.set(false);
  }

  /** 4.2 */
  public resendOtp(): void {
    const otp = this.otp();

    if (!otp || this.isOtpLoading()) {
      return;
    }

    this.isOtpLoading.set(true);
    this.otpError.set(null);

    this.api
      .resendMyIdOtp$(otp.requestId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.isOtpLoading.set(false);
          this.showOtp(result);
        },
        error: (error: unknown) => {
          this.isOtpLoading.set(false);
          this.onOtpError(error);
        },
      });
  }

  /** 4.3 */
  public validateOtp(otpCode: string): void {
    const otp = this.otp();

    if (!otp || this.isOtpLoading()) {
      return;
    }

    this.isOtpLoading.set(true);
    this.otpError.set(null);

    this.api
      .validateMyIdOtp$(otp.requestId, { otpCode })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.isOtpLoading.set(false);
          this.otp.set(null);
          this.result.set(result.documentSigningStatus);
          this.step.set('done');
          this.refreshDocuments();
        },
        error: (error: unknown) => {
          this.isOtpLoading.set(false);
          this.onOtpError(error);
        },
      });
  }

  private checkSigner(document: SigningDocumentItem | null): SigningNotice | null {
    if (!document || !isMyIdSigning(document)) {
      return { key: 'unavailable', action: 'back' };
    }

    if (!environment.signing.checkSignerPinfl) {
      return null;
    }

    const signer = findOwnSigner(document, this.authService.user()?.pinfl);

    if (!signer) {
      return REJECT_NOTICES.MYID_NOT_SIGNER;
    }

    if (signer.status === 'SIGNED') {
      return REJECT_NOTICES.ALREADY_SIGNED_BY_SIGNER;
    }

    return null;
  }

  private requestMyId(): void {
    if (!this.bridge.hasBridge()) {
      this.showNotice({ key: 'no_bridge', action: 'back' });
      return;
    }

    this.notice.set(null);
    this.otp.set(null);
    this.otpError.set(null);
    this.step.set('myId');
    this.bridge.confirmWithMyId();
  }

  /** Every MyID answer goes to the back as is (4.1): it decides whether MyID is approved. */
  private onMyIdResult(myId: NativeMyIdResult): void {
    if (this.step() !== 'myId') {
      return;
    }

    const user = this.authService.user();
    const phoneNumber = toUzFullPhoneDigits(user?.phone);

    if (!user?.pinfl || !phoneNumber) {
      this.showNotice({ key: 'no_user', action: 'back' });
      return;
    }

    this.step.set('checking');

    this.api
      .sendMyIdResult$(this.applicationId, this.documentId, { phoneNumber, signerPinfl: user.pinfl, myId })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => this.onMyIdChecked(result),
        error: (error: unknown) => this.onMyIdCheckFailed(error, myId.requestId),
      });
  }

  private onMyIdChecked(result: MyIdResultResult): void {
    if (result.status === 'OTP_SENT') {
      this.showOtp(result);
      return;
    }

    this.showNotice(REJECT_NOTICES[result.rejectReason] ?? REJECT_NOTICES.MYID_NOT_APPROVED);
  }

  private onMyIdCheckFailed(error: unknown, myIdRequestId: string): void {
    const body = readError(error);

    // MyID is approved, only the SMS failed — open the code screen with resend available.
    // 4.2 works by the MyID requestId; `requestId` in the error body is the log id (RP-3061, 4).
    if (body?.code === MyIdSigningErrorCode.SmsNotSent) {
      this.otp.set({ requestId: myIdRequestId, maskedPhone: null, resendAvailableAt: null });
      this.otpError.set({ key: 'sms_not_sent' });
      this.step.set('otp');
      return;
    }

    this.showNotice(toNotice(body?.code));
  }

  private onOtpError(error: unknown): void {
    const body = readError(error);
    const code = body?.code;

    switch (code) {
      case MyIdSigningErrorCode.OtpInvalid:
        this.otpError.set({ key: 'invalid', count: body.otpChecksLeft });
        return;
      case MyIdSigningErrorCode.OtpExpired:
        this.otp.update((otp) => (otp ? { ...otp, resendAvailableAt: null } : otp));
        this.otpError.set({ key: 'expired' });
        return;
      case MyIdSigningErrorCode.OtpResendTooEarly:
        this.otp.update((otp) => (otp ? { ...otp, resendAvailableAt: body.resendAvailableAt ?? otp.resendAvailableAt } : otp));
        this.otpError.set({ key: 'resend_too_early' });
        return;
      case MyIdSigningErrorCode.SmsNotSent:
        this.otp.update((otp) => (otp ? { ...otp, resendAvailableAt: null } : otp));
        this.otpError.set({ key: 'sms_not_sent' });
        return;
    }

    if (code && (RESTART_CODES.has(code) || UNAVAILABLE_CODES.has(code))) {
      this.showNotice(toNotice(code));
      return;
    }

    this.otpError.set({ key: 'unknown' });
  }

  private showOtp(result: MyIdOtpSentResult): void {
    this.otp.set({
      requestId: result.requestId,
      maskedPhone: result.maskedPhone,
      resendAvailableAt: result.resendAvailableAt,
    });
    this.otpError.set(null);
    this.step.set('otp');
  }

  private showNotice(notice: SigningNotice): void {
    this.otp.set(null);
    this.otpError.set(null);
    this.notice.set(notice);
    this.step.set('notice');

    if (notice.key === 'unavailable' || notice.key === 'already_signed') {
      this.refreshDocuments();
    }
  }

  /** The list (1_12) shows the new signing status / drops the fully signed document. */
  private refreshDocuments(): void {
    this.signingDocumentsService.getSigningDocuments$().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
  }
}

function readError(error: unknown): MyIdSigningError | null {
  if (!(error instanceof HttpErrorResponse)) {
    return null;
  }

  const body: unknown = error.error;

  return body && typeof body === 'object' && 'code' in body ? (body as MyIdSigningError) : null;
}

function toNotice(code: string | undefined): SigningNotice {
  if (code && UNAVAILABLE_CODES.has(code)) {
    return { key: 'unavailable', action: 'back' };
  }

  if (code === MyIdSigningErrorCode.OtpAttemptsExceeded) {
    return { key: 'attempts_exceeded', action: 'restart' };
  }

  if (code === MyIdSigningErrorCode.OtpResendLimitExceeded) {
    return { key: 'resend_limit', action: 'restart' };
  }

  if (code && RESTART_CODES.has(code)) {
    return { key: 'expired', action: 'restart' };
  }

  return { key: 'failed', action: 'restart' };
}
