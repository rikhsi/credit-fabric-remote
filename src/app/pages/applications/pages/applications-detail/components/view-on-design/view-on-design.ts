import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NzSkeletonModule } from 'ng-zorro-antd/skeleton';
import { ApplicationConditionsCard } from '../application-conditions-card/application-conditions-card';
import { ApplicationBranchAlert } from '../application-branch-alert/application-branch-alert';
import { DocsApplication, SigningDocsGroup } from '../../../../components';
import { OnlineApplication } from '@api/models/los/application';
import { SigningDocumentsService } from '@pages/documents/services';
import { toDocumentCard } from '@pages/documents/utils';
import { AuthService } from '@core/services/auth.service';

@Component({
  selector: 'cf-view-on-design',
  imports: [ApplicationConditionsCard, ApplicationBranchAlert, DocsApplication, SigningDocsGroup, NzSkeletonModule],
  templateUrl: './view-on-design.html',
  styleUrl: './view-on-design.less',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [SigningDocumentsService],
})
export class ViewOnDesign implements OnInit {
  private readonly signingDocumentsService = inject(SigningDocumentsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly authService = inject(AuthService);

  application = input.required<OnlineApplication>();
  applicationId = input.required<number>();

  /** Fallback: documents that came with the application itself. */
  readonly docs = computed(() => this.application().docs ?? []);

  readonly isSigningLoading = computed(() => this.signingDocumentsService.isLoading());

  /** Documents waiting for signature (same source as the «Документы на подпись» page), filtered by application id. */
  readonly signingGroup = computed(() => {
    const applicationId = String(this.applicationId());
    const application = this.signingDocumentsService.applications().find((item) => String(item.applicationId) === applicationId);

    if (!application?.documents?.length) {
      return null;
    }

    return {
      applicationId: application.applicationId,
      applicationNumber: application.applicationNumber,
      docs: application.documents.map((document) => toDocumentCard(document, this.authService.user()?.pinfl)),
    };
  });

  ngOnInit(): void {
    this.signingDocumentsService.getSigningDocuments$().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
  }
}
