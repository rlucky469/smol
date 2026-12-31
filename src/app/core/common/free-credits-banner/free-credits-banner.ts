import { Component, input, signal } from '@angular/core';

// "100 free AI credits" message, shown on every page (main layout and chat layout)
@Component({
  selector: 'app-free-credits-banner',
  templateUrl: './free-credits-banner.html',
  styleUrl: './free-credits-banner.scss',
  host: { '[class.on-page]': '!compact()' },
})
export class FreeCreditsBanner {
  // Chat page: one line with "Read more", so the chat keeps its space
  compact = input(false);
  expanded = signal(false);

  readonly faqUrl =
    'https://support.fundsforngos.org/hc/en-us/categories/200373952-fundsforNGOs-Premium';
}
