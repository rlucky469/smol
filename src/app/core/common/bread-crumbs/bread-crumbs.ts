import { Component, Input } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FreeCreditsBanner } from '../free-credits-banner/free-credits-banner';


@Component({
  selector: 'app-bread-crumbs',
  imports: [CommonModule, RouterLink, FreeCreditsBanner],
  templateUrl: './bread-crumbs.html',
  styleUrl: './bread-crumbs.scss',
})
export class BreadCrumbs {
  environment = environment
  constructor() { }

  @Input() title = '';
  @Input() url = '';
  @Input() parentsTitle = ''
  ngOnInit(): void {
  
  }


}
