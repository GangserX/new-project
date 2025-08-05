import { Injectable } from '@angular/core';
import { HttpRequest, HttpHandler, HttpEvent, HttpInterceptor, HttpErrorResponse } from '@angular/common/http';
import { Observable, throwError } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';
import { AuthService } from '../services/auth.service';
import { Router } from '@angular/router';

@Injectable()
export class AuthInterceptor implements HttpInterceptor {

  constructor(
    private authService: AuthService,
    private router: Router
  ) { }

  intercept(request: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    // Get the current token
    const token = this.authService.getCurrentToken();

    // Clone the request and add authorization header if token exists
    if (token) {
      request = this.addToken(request, token);
    }

    return next.handle(request).pipe(
      catchError((error: HttpErrorResponse) => {
        // Handle 401 Unauthorized errors
        if (error.status === 401) {
          return this.handle401Error(request, next);
        }

        // Handle other errors
        return throwError(error);
      })
    );
  }

  private addToken(request: HttpRequest<any>, token: string): HttpRequest<any> {
    return request.clone({
      setHeaders: {
        Authorization: `Bearer ${token}`
      }
    });
  }

  private handle401Error(request: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {
    // Try to refresh the token
    return this.authService.refreshToken().pipe(
      switchMap((response) => {
        if (response.success && response.token) {
          // Retry the original request with the new token
          return next.handle(this.addToken(request, response.token));
        } else {
          // Refresh failed, logout user
          this.authService.logout();
          return throwError('Token refresh failed');
        }
      }),
      catchError((error) => {
        // Refresh failed, logout user
        this.authService.logout();
        return throwError(error);
      })
    );
  }
}
