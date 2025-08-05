import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

export const authGuard: CanActivateFn = (route, state) => {
  const authService = inject(AuthService);
  const router = inject(Router);

  // Check if user is authenticated
  if (authService.isAuthenticated()) {

    // Check for required roles if specified in route data
    const requiredRoles = route.data['roles'] as string[];

    if (requiredRoles && requiredRoles.length > 0) {
      if (authService.hasRole(requiredRoles)) {
        return true;
      } else {
        // User doesn't have required role, redirect to appropriate dashboard
        redirectToDashboard(authService, router);
        return false;
      }
    }

    return true;
  }

  // User is not authenticated, redirect to login
  router.navigate(['/login'], {
    queryParams: { returnUrl: state.url }
  });
  return false;
};

function redirectToDashboard(authService: AuthService, router: Router): void {
  const userRole = authService.getUserRole();

  switch (userRole) {
    case 'admin':
      router.navigate(['/admin/dashboard']);
      break;
    case 'teacher':
      router.navigate(['/teacher/dashboard']);
      break;
    case 'student':
      router.navigate(['/student/dashboard']);
      break;
    default:
      router.navigate(['/login']);
  }
}
