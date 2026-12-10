import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NzButtonComponent } from 'ng-zorro-antd/button';
import { NgxExtendedPdfViewerModule, pdfDefaultOptions } from 'ngx-extended-pdf-viewer';
import { NzSpinComponent } from 'ng-zorro-antd/spin';
import { ActivatedRoute, Router } from '@angular/router';
import { translate, TranslocoDirective } from '@jsverse/transloco';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { SigningDocumentsService } from '../../services';
import { RootRoute } from '@app/constants/route-path';
import { RouteParam } from '@app/constants/route-param';
import { NativeMyIdResult } from '@app/typings/bridge';
import { BridgeService } from '@core/services/bridge.service';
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
  imports: [NzButtonComponent, NzIconDirective, TranslocoDirective, NgxExtendedPdfViewerModule, NzSpinComponent, BounceDirective],
  templateUrl: './document-detail.html',
  styleUrl: './document-detail.less',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DocumentDetail implements OnInit {
  private readonly splashService = inject(SplashService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly bridge = inject(BridgeService);
  private readonly signingDocumentsService = inject(SigningDocumentsService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  public readonly isLoading = signal<boolean>(true);
  /** Waiting for the MyID confirmation result from native. */
  public readonly isSigning = signal<boolean>(false);
  /** Source for the PDF viewer: decoded Blob (or a link when backend returns a URL). */
  public readonly pdfSrc = signal<Blob | string>(null);

  public readonly document = computed(() => this.signingDocumentsService.findDocument(this.applicationId, this.documentId));
  public readonly title = computed(() => this.document()?.documentName ?? '');
  /** Only a document from the signing list that the client can see. */
  public readonly canSign = computed(() => !!this.document() && !!this.pdfSrc());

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

    this.bridge.myIdResult$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((result) => this.onMyIdResult(result));

    this.initDocument();
  }

  onBack(): void {
    if (this.backRoute) {
      void this.router.navigateByUrl(this.backRoute);
    } else {
      void this.router.navigate(['/', RootRoute.Documents]);
    }
  }

  /** Signing is confirmed through MyID in native; the result comes back to `onMyIdResult`. */
  onSign(): void {
    if (this.isSigning() || !this.canSign() || !this.bridge.hasBridge()) {
      return;
    }

    this.isSigning.set(true);
    this.bridge.confirmWithMyId();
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

  /**
   * PENDING — MyID is still in progress, keep the button busy and wait for the next status.
   * APPROVED — confirmed. EXPIRED (or anything unknown) — failed, the client can try again.
   */
  private onMyIdResult(result: NativeMyIdResult): void {
    if (!this.isSigning()) {
      return;
    }

    switch (result?.requestStatus) {
      case 'PENDING':
        return;
      case 'APPROVED':
        this.isSigning.set(false);
        this.toast.success(translate('documents.sign.success.title'), translate('documents.sign.success.description'));
        this.onBack();
        return;
      default:
        this.isSigning.set(false);
        this.toast.error(translate('documents.sign.failed.title'), translate('documents.sign.failed.description'));
    }
  }
}
