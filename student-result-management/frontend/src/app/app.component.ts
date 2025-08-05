import { Component, OnInit } from '@angular/core';
import { Observable } from 'rxjs';
import { AuthService } from './core/services/auth.service';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.scss']
})
export class AppComponent implements OnInit {
  title = 'Student Result Management System';
  isAuthenticated$: Observable<boolean>;
  sidenavWidth = 280;

  constructor(private authService: AuthService) {
    this.isAuthenticated$ = new Observable(observer => {
      this.authService.currentUser$.subscribe(user => {
        observer.next(!!user);
      });
    });
  }

  ngOnInit(): void {
    // Any initialization logic
  }
}
