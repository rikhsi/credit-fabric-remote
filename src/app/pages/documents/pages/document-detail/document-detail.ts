import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, linkedSignal, OnInit, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NzButtonComponent } from 'ng-zorro-antd/button';
import { NgxExtendedPdfViewerModule, pdfDefaultOptions } from 'ngx-extended-pdf-viewer';
import { NzSpinComponent } from 'ng-zorro-antd/spin';
import { ActivatedRoute, Router } from '@angular/router';
import { translate, TranslocoDirective } from '@jsverse/transloco';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { DocumentSigningService, SigningDocumentsService } from '../../services';
import { SigningOtp } from '../../components';
import { isMyIdSigning } from '../../utils';
import { RootRoute } from '@app/constants/route-path';
import { RouteParam } from '@app/constants/route-param';
import { SplashService } from '@core/services/splash.service';
import { ToastService } from '@core/services/toast.service';
import { Empty } from '@shared/components';
import { BounceDirective } from '@shared/directives';
import { resolveAssetUrl } from '@shared/utils/assets-base-url';
import { base64ToPdfBlob, isPdfUrl, normalizePdfBase64 } from '@shared/utils/pdf';

/**
 * The remote runs inside the host page (corp-dev), so the default relative `assets` folder points
 * to the host, which answers with its index.html instead of pdf.js scripts — the viewer never starts.
 * Point pdf.js (viewer-*.mjs, pdf.worker-*.mjs, locales, cmaps) to the remote's own assets.
 */
function usePdfAssetsOfRemote(): void {
  pdfDefaultOptions.assetsFolder = resolveAssetUrl(inject(DOCUMENT), 'assets');
}

@Component({
  selector: 'cf-document-detail',
  imports: [
    NzButtonComponent,
    NzIconDirective,
    TranslocoDirective,
    NgxExtendedPdfViewerModule,
    NzSpinComponent,
    BounceDirective,
    SigningOtp,
    Empty,
  ],
  templateUrl: './document-detail.html',
  styleUrl: './document-detail.less',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [DocumentSigningService],
})
export class DocumentDetail implements OnInit {
  private readonly splashService = inject(SplashService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly signingDocumentsService = inject(SigningDocumentsService);
  private readonly signing = inject(DocumentSigningService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  public readonly isLoading = signal<boolean>(true);
  /** Source for the PDF viewer: decoded Blob (or a link when backend returns a URL). */
  public readonly pdfSrc = signal<Blob | string>(null);

  public readonly document = computed(() => this.signingDocumentsService.findDocument(this.applicationId, this.documentId));
  /** Keeps the name after a fully signed document leaves the list (result screen). */
  public readonly title = linkedSignal<string, string>({
    source: () => this.document()?.documentName ?? '',
    computation: (name, previous) => name || previous?.value || '',
  });
  /** «Подписать» is shown only for documents signed with MyID (EDS is switched off). */
  public readonly hasMyIdSigning = computed(() => isMyIdSigning(this.document()));
  /** Only a document from the signing list that the client can see. */
  public readonly canSign = computed(() => this.hasMyIdSigning() && !!this.pdfSrc());

  public readonly step = this.signing.step;
  public readonly notice = this.signing.notice;
  public readonly otp = this.signing.otp;
  public readonly otpError = this.signing.otpError;
  public readonly isOtpLoading = this.signing.isOtpLoading;
  public readonly result = this.signing.result;
  /** MyID in ДБО or its check on the back. */
  public readonly isSigning = computed(() => this.step() === 'myId' || this.step() === 'checking');
  /** The PDF stays mounted (pdf.js is heavy to restart) and is only hidden behind the signing screens. */
  public readonly isPdfHidden = computed(() => this.step() === 'otp' || this.step() === 'notice' || this.step() === 'done');

  /** Where the document was opened from: `/documents` or `/applications/:id`. Only in-app paths are accepted. */
  get backRoute(): string | null {
    const value = this.route.snapshot.queryParams['backRoute'];

    return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : null;
  }

  get applicationId(): string {
    return String(this.route.snapshot.params[RouteParam.AppId] ?? '');
  }

  get documentId(): string {
    return String(this.route.snapshot.params[RouteParam.DocId] ?? '');
  }

  constructor() {
    // Must run before <ngx-extended-pdf-viewer> is created.
    usePdfAssetsOfRemote();
  }

  ngOnInit(): void {
    this.splashService.hide = true;

    this.initDocument();
  }

  onBack(): void {
    if (this.backRoute) {
      void this.router.navigateByUrl(this.backRoute);
    } else {
      void this.router.navigate(['/', RootRoute.Documents]);
    }
  }

  /** MyID in ДБО → 4.1 → SMS code → 4.3, see `DocumentSigningService`. */
  onSign(): void {
    if (this.isSigning() || !this.canSign()) {
      return;
    }

    this.signing.start(this.applicationId, this.documentId, this.document());
  }

  onNoticeAction(): void {
    if (this.notice()?.action === 'restart') {
      this.signing.restart();
      return;
    }

    this.onBack();
  }

  onOtpSubmit(code: string): void {
    this.signing.validateOtp(code);
  }

  onOtpResend(): void {
    this.signing.resendOtp();
  }

  onOtpCancel(): void {
    this.signing.reset();
  }

  pdfLoaded(): void {
    this.isLoading.set(false);
  }

  pdfFailed(): void {
    this.toast.error(translate('pdf.failed.title'), translate('pdf.failed.desc'));

    void this.router.navigate(['/', RootRoute.Documents]);
  }

  private initDocument(): void {
    // Meta (name, signers) is optional for rendering; content is required.
    this.signingDocumentsService.ensureLoaded$().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();

    this.signingDocumentsService
      .getContent$(this.applicationId, this.documentId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => this.setContent(result.contentBase64),
        error: () => void this.router.navigate(['/', RootRoute.Documents]),
      });
  }

  /**
   * Backend may send base64 wrapped in quotes / with a data URL prefix / with line breaks.
   * The viewer gets a decoded Blob: browsers block big `data:` URLs, and a broken prefix made pdf.js fail.
   */
  private setContent(content: string): void {
    if (isPdfUrl(content)) {
      const url = content.trim().replace(/^["']+|["']+$/g, '');

      this.pdfSrc.set(url);
      return;
    }

    const base64 = normalizePdfBase64(content);

    if (!base64) {
      this.pdfFailed();
      return;
    }

    try {
      this.pdfSrc.set(base64ToPdfBlob(base64));
    } catch {
      this.pdfFailed();
    }
  }
}
