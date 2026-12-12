import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { WORKING_HOURS } from '@app/constants/working-hours';
import { isWorkingTime } from '@shared/utils/working-hours';

/**
 * Applications are accepted only in working hours (guard, loan list, eligibility).
 * `environment.workingHours.enabled = false` switches the check off: always open.
 */
@Injectable({ providedIn: 'root' })
export class WorkingHoursService {
  private readonly enabled = WORKING_HOURS.enabled;

  public readonly isOpen = signal<boolean>(this.isOpenNow());

  constructor() {
    if (!this.enabled) {
      return;
    }

    const intervalId = setInterval(() => this.check(), WORKING_HOURS.checkIntervalMs);

    inject(DestroyRef).onDestroy(() => clearInterval(intervalId));
  }

  public check(): boolean {
    const isOpen = this.isOpenNow();

    this.isOpen.set(isOpen);

    return isOpen;
  }

  private isOpenNow(): boolean {
    return !this.enabled || isWorkingTime(new Date());
  }
}
