import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { disabled, form, FormField, maxLength, minLength, required } from '@angular/forms/signals';
import { TranslocoDirective } from '@jsverse/transloco';
import { NzButtonComponent } from 'ng-zorro-antd/button';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzModalRef } from 'ng-zorro-antd/modal';
import { NzTypographyComponent } from 'ng-zorro-antd/typography';
import { DocumentSigningService } from '../../services';
import { InputOtp } from '@shared/components';
import { BounceDirective } from '@shared/directives';
import { SecondsToTimePipe } from '@shared/pipes';
import { TimerService } from '@shared/services';

const OTP_LENGTH = 6;

/** Seconds left until `resendAvailableAt`; 0 when it is unknown or already passed. */
function secondsUntil(isoDate: string | null | undefined): number {
  const time = isoDate ? Date.parse(isoDate) : NaN;

  return Number.isNaN(time) ? 0 : Math.max(0, Math.ceil((time - Date.now()) / 1000));
}

/**
 * SMS code entry for document signing (RP-3073), same as the offer consent code (`cf-modal-otp`):
 * a modal on desktop, a full step screen with the button at the bottom on mobile (`inline`).
 */
@Component({
  selector: 'cf-signing-otp',
  imports: [
    TranslocoDirective,
    NzButtonComponent,
    NzIconDirective,
    NzTypographyComponent,
    InputOtp,
    FormField,
    BounceDirective,
    SecondsToTimePipe,
  ],
  templateUrl: './signing-otp.html',
  styleUrl: './signing-otp.less',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [TimerService],
  host: {
    '[class.inline]': 'inline()',
  },
})
export class SigningOtp {
  private readonly signing = inject(DocumentSigningService);
  private readonly nmRef = inject(NzModalRef, { optional: true });
  private readonly timerService = inject(TimerService);

  readonly inline = input(false);

  readonly state = this.signing.otp;
  readonly error = this.signing.otpError;
  readonly isLoading = this.signing.isOtpLoading;

  readonly form = form(signal({ code: '' }), (schemaPath) => {
    required(schemaPath.code);
    minLength(schemaPath.code, OTP_LENGTH);
    maxLength(schemaPath.code, OTP_LENGTH);
    disabled(schemaPath.code, () => this.isLoading());
  });

  readonly leftTime = computed(() => this.timerService.leftTime());
  readonly running = computed(() => this.timerService.running());

  constructor() {
    // A new code (or a new resend time from 429) restarts the timer.
    // The typed code is kept: nz-input-otp does not redraw its cells for an empty value.
    effect(() => {
      const resendAvailableAt = this.state()?.resendAvailableAt;

      untracked(() => {
        const seconds = secondsUntil(resendAvailableAt);

        if (seconds > 0) {
          this.timerService.start(seconds);
        } else {
          this.timerService.stop();
        }
      });
    });
  }

  submit(): void {
    if (this.form.code().invalid() || this.isLoading()) {
      return;
    }

    this.signing.validateOtp(this.form.code().value());
  }

  resend(): void {
    if (this.running() || this.isLoading()) {
      return;
    }

    this.signing.resendOtp();
  }

  /** Modal only; on mobile the page «Назад» returns to the document. */
  close(): void {
    this.nmRef?.close();
  }
}
