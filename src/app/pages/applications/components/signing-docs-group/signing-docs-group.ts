import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { NzButtonComponent } from 'ng-zorro-antd/button';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { DocsApplication } from '../docs-application/docs-application';
import { ApplicationStatus } from '@api/models/los/application';
import { RootRoute } from '@app/constants/route-path';
import { DocumentCardItem } from '@app/typings/document';
import { BounceDirective } from '@shared/directives';

/** Card «Заявка № … / Подпишите документы» with the list of documents waiting for signature. */
@Component({
  selector: 'cf-signing-docs-group',
  imports: [TranslocoDirective, NzButtonComponent, NzIconDirective, DocsApplication, BounceDirective],
  templateUrl: './signing-docs-group.html',
  styleUrl: './signing-docs-group.less',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SigningDocsGroup {
  private readonly router = inject(Router);

  applicationId = input.required<number | string>();
  applicationNumber = input<string>('');
  docs = input<DocumentCardItem[]>([]);
  /**
   * Shown on the application page itself: the page header already has the application number
   * and the user is already there, so the «Заявка № …» badge and «Перейти к заявке» are hidden.
   */
  insideApplication = input<boolean>(false);

  /** Docs card shows the "sign the documents" header for this status. */
  readonly signingStatus = ApplicationStatus.OnDesign;

  goToApplication(): void {
    void this.router.navigate(['/', RootRoute.Applications, this.applicationId()]);
  }
}
