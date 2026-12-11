import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { disabled, form, FormField, maxLength, minLength, required } from '@angular/forms/signals';
import { TranslocoDirective } from '@jsverse/transloco';
import { NzButtonComponent } from 'ng-zorro-antd/button';
import { NzTypographyComponent } from 'ng-zorro-antd/typography';
import { SigningOtpError, SigningOtpState } from '../../services';
import { InputOtp } from '@shared/components';
import { BounceDirective } from '@shared/directives';
import { SecondsToTimePipe } from '@shared/pipes';
import { TimerService } from '@shared/services';

const OTP_LENGTH = 6;

/** Seconds left until `resendAvailableAt`; 0 when it is unknown or already passed. */
function secondsUntil(isoDate: string | null): number {
  const time = isoDate ? Date.parse(isoDate) : NaN;

  return Number.isNaN(time) ? 0 : Math.max(0, Math.ceil((time - Date.now()) / 1000));
}

/** SMS code entry for document signing (RP-3073): 6 digits, resend timer, server errors. */
@Component({
  selector: 'cf-signing-otp',
  imports: [TranslocoDirective, NzButtonComponent, NzTypographyComponent, InputOtp, FormField, BounceDirective, SecondsToTimePipe],
  templateUrl: './signing-otp.html',
  styleUrl: './signing-otp.less',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [TimerService],
})
export class SigningOtp {
  private readonly timerService = inject(TimerService);

  readonly state = input.required<SigningOtpState>();
  readonly error = input<SigningOtpError | null>(null);
  readonly isLoading = input<boolean>(false);

  readonly submitted = output<string>();
  readonly resend = output<void>();
  readonly cancelled = output<void>();

  readonly form = form(signal({ code: '' }), (schemaPath) => {
    required(schemaPath.code);
    minLength(schemaPath.code, OTP_LENGTH);
    maxLength(schemaPath.code, OTP_LENGTH);
    disabled(schemaPath.code, () => this.isLoading());
  });

  readonly leftTime = computed(() => this.timerService.leftTime());
  readonly running = computed(() => this.timerService.running());

  constructor() {
    // A new code (or a new resend time from 429) restarts the timer and clears the typed code.
    effect(() => {
      const { resendAvailableAt } = this.state();

      untracked(() => {
        const seconds = secondsUntil(resendAvailableAt);

        if (seconds > 0) {
          this.timerService.start(seconds);
        } else {
          this.timerService.stop();
        }

        this.form.code().value.set('');
      });
    });
  }

  submit(): void {
    if (this.form.code().invalid() || this.isLoading()) {
      return;
    }

    this.submitted.emit(this.form.code().value());
  }

  onResend(): void {
    if (this.running() || this.isLoading()) {
      return;
    }

    this.resend.emit();
  }
}
