import { Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Store } from '@ngrx/store';
import { WalletActions } from '../../../store/wallet/wallet.actions';
import { selectAiAccess } from '../../../store/wallet/wallet.selectors';

// Shown wherever an AI feature is locked: balance loading, balance failed to load, or 0 credits
@Component({
  selector: 'app-no-credits',
  imports: [RouterLink],
  templateUrl: './no-credits.html',
  styleUrl: './no-credits.scss',
})
export class NoCredits {
  private store = inject(Store);

  title = input("You're out of credits");
  message = input('Add credits to continue using AI features.');
  compact = input(false);

  access = this.store.selectSignal(selectAiAccess);

  retry(): void {
    this.store.dispatch(WalletActions.loadWallet());
  }
}
