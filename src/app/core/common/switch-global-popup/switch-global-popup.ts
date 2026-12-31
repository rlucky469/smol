import { Component, ViewEncapsulation, inject, signal } from '@angular/core';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { CookieService } from 'ngx-cookie-service';
import { Api } from '../../services/api';
import { Common } from '../../services/common';
import { Login } from '../../services/login';
import { Toast } from '../../services/toast';
import { environment } from '../../../../environments/environment';

// Shown once to members on the LOCAL dashboard (opened from app.ts)
@Component({
  selector: 'app-switch-global-popup',
  templateUrl: './switch-global-popup.html',
  styleUrl: './switch-global-popup.scss',
  encapsulation: ViewEncapsulation.None,
})
export class SwitchGlobalPopup {
  private activeModal = inject(NgbActiveModal);
  private cookies = inject(CookieService);
  private API = inject(Api);
  private common = inject(Common);
  private loginService = inject(Login);
  private toast = inject(Toast);

  loading = signal(false);

  close(): void {
    this.activeModal.dismiss();
  }

  // Saved for this site only (no shared domain), so signing out on another dashboard site keeps it
  markSeen(): void {
    this.cookies.set(environment.globalPopupSeen, '1', { expires: 365, path: '/', sameSite: 'Lax' });
  }

  ViewTypeChange(): void {
    const memberInfo = this.loginService.getUser();
    if (!memberInfo || this.loading()) return;
    this.loading.set(true);

    this.API.apiPost('Member/AddDashboardPreference', {
      MemberId: memberInfo.memberIndex,
      ViewType: 'GLOBAL',
    }).subscribe({
      next: (res) => {
        if (res?.status !== 1) return this.switchFailed();

        memberInfo.viewType = res.viewType || 'GLOBAL';
        const EncrDecrUser = this.common.encrypt(environment.userKey, memberInfo);
        this.common.setCookie(environment.user, EncrDecrUser, 1);
        this.markSeen();
        window.location.reload();
      },
      error: () => this.switchFailed(),
    });
  }

  // Not marked as seen: the member wanted to switch, so the popup comes back on the next visit
  private switchFailed(): void {
    this.loading.set(false);
    this.activeModal.close();
    this.toast.danger(environment.ErrorMsg, 3000);
  }
}
