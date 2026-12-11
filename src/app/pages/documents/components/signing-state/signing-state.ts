import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { NzButtonComponent } from 'ng-zorro-antd/button';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { NzTypographyComponent } from 'ng-zorro-antd/typography';
import { DocumentSigningService, SigningNoticeAction } from '../../services';
import { BounceDirective } from '@shared/directives';

/** Closing the modal with this result means «Вернуться к документам». */
export const SIGNING_STATE_LEAVE = 'leave';

interface SigningStateView {
  success: boolean;
  icon: string;
  title: string;
  description: string;
  actionLabel: string;
  action: SigningNoticeAction;
}

/**
 * Where the signing flow stopped: the signature is accepted (SIGNED / PARTIALLY_SIGNED)
 * or a text with «Начать заново» / «Вернуться к документам».
 * A modal on desktop (like `cf-info-modal`), a step screen with the button at the bottom on mobile (`inline`).
 */
@Component({
  selector: 'cf-signing-state',
  imports: [TranslocoDirective, NzButtonComponent, NzIconDirective, NzTypographyComponent, BounceDirective],
  templateUrl: './signing-state.html',
  styleUrl: './signing-state.less',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.inline]': 'inline()',
  },
})
export class SigningState {
  private readonly signing = inject(DocumentSigningService);
  private readonly nmRef = inject(NzModalRef, { optional: true });

  readonly inline = input(false);

  /** «Вернуться к документам» on the mobile screen (the modal closes with `SIGNING_STATE_LEAVE`). */
  readonly leave = output<void>();

  readonly view = computed<SigningStateView | null>(() => {
    if (this.signing.step() === 'done') {
      const key = this.signing.result() === 'PARTIALLY_SIGNED' ? 'partially_signed' : 'signed';

      return {
        success: true,
        icon: 'check-circle',
        title: `documents.signing.result.${key}.title`,
        description: `documents.signing.result.${key}.description`,
        actionLabel: 'documents.signing.action.to_documents',
        action: 'back',
      };
    }

    const notice = this.signing.notice();

    if (!notice) {
      return null;
    }

    return {
      success: false,
      icon: 'exclamation-circle',
      title: `documents.signing.notice.${notice.key}.title`,
      description: `documents.signing.notice.${notice.key}.description`,
      actionLabel: notice.action === 'restart' ? 'documents.signing.action.restart' : 'documents.signing.action.to_documents',
      action: notice.action,
    };
  });

  onAction(): void {
    if (this.view()?.action === 'restart') {
      // The page closes the modal itself once MyID starts.
      this.signing.restart();
      return;
    }

    if (this.nmRef) {
      this.nmRef.close(SIGNING_STATE_LEAVE);
      return;
    }

    this.leave.emit();
  }

  close(): void {
    this.nmRef?.close();
  }
}
