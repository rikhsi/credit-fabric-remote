import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  linkedSignal,
  OnInit,
  signal,
  untracked,
  ViewContainerRef,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { BreakpointObserver } from '@angular/cdk/layout';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { map, take } from 'rxjs';
import { NzButtonComponent } from 'ng-zorro-antd/button';
import { NzModalRef, NzModalService } from 'ng-zorro-antd/modal';
import { NgxExtendedPdfViewerModule, pdfDefaultOptions } from 'ngx-extended-pdf-viewer';
import { NzSpinComponent } from 'ng-zorro-antd/spin';
import { ActivatedRoute, Router } from '@angular/router';
import { translate, TranslocoDirective } from '@jsverse/transloco';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { DocumentSigningService, SigningDocumentsService, SigningStep } from '../../services';
import { SIGNING_STATE_LEAVE, SigningOtp, SigningState } from '../../components';
import { isMyIdSigning } from '../../utils';
import { RootRoute } from '@app/constants/route-path';
import { RouteParam } from '@app/constants/route-param';
import { Breakpoint } from '@app/constants/breakpoint';
import { SplashService } from '@core/services/splash.service';
import { ToastService } from '@core/services/toast.service';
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
    SigningState,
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
  private readonly nmService = inject(NzModalService);
  private readonly vcRef = inject(ViewContainerRef);
  private readonly breakpointObserver = inject(BreakpointObserver);

  /** Signing modal (desktop) and the step it was opened for. */
  private modalRef: NzModalRef | null = null;
  private modalStep: SigningStep | null = null;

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

  readonly isMobile = toSignal(this.breakpointObserver.observe(Breakpoint.MOBILE).pipe(map((state) => state.matches)), {
    initialValue: false,
  });

  public readonly step = this.signing.step;
  /** MyID in ДБО or its check on the back. */
  public readonly isSigning = computed(() => this.step() === 'myId' || this.step() === 'checking');
  /** Code / text / result after MyID: modals on desktop, step screens on mobile (like the loan application). */
  public readonly hasSigningScreen = computed(() => this.step() === 'otp' || this.step() === 'notice' || this.step() === 'done');
  /** Mobile steps take the PDF's place; the viewer stays mounted (pdf.js is heavy to restart). */
  public readonly isPdfHidden = computed(() => this.isMobile() && this.hasSigningScreen());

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

    effect(() => {
      const step = this.hasSigningScreen() && !this.isMobile() ? this.step() : null;

      untracked(() => this.syncModal(step));
    });

    this.destroyRef.onDestroy(() => this.closeModal());
  }

  ngOnInit(): void {
    this.splashService.hide = true;

    this.initDocument();
  }

  /** On a mobile step «Назад» goes one step back (to the document), like the loan application. */
  onBack(): void {
    if (this.isMobile() && (this.step() === 'otp' || this.step() === 'notice')) {
      this.signing.reset();
      return;
    }

    this.leave();
  }

  /** Back to where the document was opened from. */
  leave(): void {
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

  /** Desktop: the code is a modal like the offer consent code; the text / result is a modal like `cf-info-modal`. */
  private syncModal(step: SigningStep | null): void {
    const kind = step === 'otp' ? SigningOtp : step ? SigningState : null;
    const currentKind = this.modalStep === 'otp' ? SigningOtp : this.modalStep ? SigningState : null;

    if (kind === currentKind) {
      this.modalStep = step;
      return;
    }

    this.closeModal();

    if (!kind) {
      return;
    }

    const modalRef = this.nmService.create<SigningOtp | SigningState>({
      nzTitle: null,
      nzClosable: false,
      nzCloseIcon: null,
      nzContent: kind,
      nzCentered: true,
      nzFooter: null,
      nzWidth: 'auto',
      nzMaskClosable: false,
      nzViewContainerRef: this.vcRef,
    });

    this.modalRef = modalRef;
    this.modalStep = step;

    modalRef.afterClose.pipe(take(1)).subscribe((result: unknown) => this.onModalClosed(modalRef, result));
  }

  private closeModal(): void {
    const modalRef = this.modalRef;

    this.modalRef = null;
    this.modalStep = null;
    modalRef?.close();
  }

  /** Closed by the user (×, Esc, «Вернуться к документам»); a close on a step change is ignored. */
  private onModalClosed(modalRef: NzModalRef, result: unknown): void {
    if (modalRef !== this.modalRef) {
      return;
    }

    this.modalRef = null;
    this.modalStep = null;

    if (result === SIGNING_STATE_LEAVE || this.step() === 'done') {
      this.leave();
      return;
    }

    this.signing.reset();
  }
}
