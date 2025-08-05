import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { environment } from '../../../environments/environment';

export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
  pagination?: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

export interface QueryParams {
  page?: number;
  limit?: number;
  search?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  [key: string]: any;
}

@Injectable({
  providedIn: 'root'
})
export class ApiService {
  private readonly API_URL = environment.apiUrl;

  constructor(private http: HttpClient) { }

  // Generic CRUD operations
  get<T>(endpoint: string, params?: QueryParams): Observable<ApiResponse<T>> {
    const httpParams = this.buildHttpParams(params);
    return this.http.get<ApiResponse<T>>(`${this.API_URL}/${endpoint}`, { params: httpParams })
      .pipe(catchError(this.handleError));
  }

  getById<T>(endpoint: string, id: string): Observable<ApiResponse<T>> {
    return this.http.get<ApiResponse<T>>(`${this.API_URL}/${endpoint}/${id}`)
      .pipe(catchError(this.handleError));
  }

  post<T>(endpoint: string, data: any): Observable<ApiResponse<T>> {
    return this.http.post<ApiResponse<T>>(`${this.API_URL}/${endpoint}`, data)
      .pipe(catchError(this.handleError));
  }

  put<T>(endpoint: string, id: string, data: any): Observable<ApiResponse<T>> {
    return this.http.put<ApiResponse<T>>(`${this.API_URL}/${endpoint}/${id}`, data)
      .pipe(catchError(this.handleError));
  }

  patch<T>(endpoint: string, id: string, data: any): Observable<ApiResponse<T>> {
    return this.http.patch<ApiResponse<T>>(`${this.API_URL}/${endpoint}/${id}`, data)
      .pipe(catchError(this.handleError));
  }

  delete<T>(endpoint: string, id: string): Observable<ApiResponse<T>> {
    return this.http.delete<ApiResponse<T>>(`${this.API_URL}/${endpoint}/${id}`)
      .pipe(catchError(this.handleError));
  }

  // File upload
  upload(endpoint: string, file: File, additionalData?: any): Observable<ApiResponse> {
    const formData = new FormData();
    formData.append('file', file);

    if (additionalData) {
      Object.keys(additionalData).forEach(key => {
        formData.append(key, additionalData[key]);
      });
    }

    return this.http.post<ApiResponse>(`${this.API_URL}/${endpoint}`, formData)
      .pipe(catchError(this.handleError));
  }

  // Download file
  download(endpoint: string, filename?: string): Observable<Blob> {
    return this.http.get(`${this.API_URL}/${endpoint}`, {
      responseType: 'blob'
    }).pipe(catchError(this.handleError));
  }

  // Specific API methods for the application

  // User Management
  getUsers(params?: QueryParams): Observable<ApiResponse> {
    return this.get('admin/users', params);
  }

  createUser(userData: any): Observable<ApiResponse> {
    return this.post('admin/users', userData);
  }

  updateUser(id: string, userData: any): Observable<ApiResponse> {
    return this.put('admin/users', id, userData);
  }

  deleteUser(id: string): Observable<ApiResponse> {
    return this.delete('admin/users', id);
  }

  // Course Management
  getCourses(params?: QueryParams): Observable<ApiResponse> {
    return this.get('courses', params);
  }

  createCourse(courseData: any): Observable<ApiResponse> {
    return this.post('courses', courseData);
  }

  updateCourse(id: string, courseData: any): Observable<ApiResponse> {
    return this.put('courses', id, courseData);
  }

  deleteCourse(id: string): Observable<ApiResponse> {
    return this.delete('courses', id);
  }

  // Subject Management
  getSubjects(params?: QueryParams): Observable<ApiResponse> {
    return this.get('subjects', params);
  }

  createSubject(subjectData: any): Observable<ApiResponse> {
    return this.post('subjects', subjectData);
  }

  updateSubject(id: string, subjectData: any): Observable<ApiResponse> {
    return this.put('subjects', id, subjectData);
  }

  deleteSubject(id: string): Observable<ApiResponse> {
    return this.delete('subjects', id);
  }

  // Result Management
  getResults(params?: QueryParams): Observable<ApiResponse> {
    return this.get('results', params);
  }

  createResult(resultData: any): Observable<ApiResponse> {
    return this.post('results', resultData);
  }

  updateResult(id: string, resultData: any): Observable<ApiResponse> {
    return this.put('results', id, resultData);
  }

  deleteResult(id: string): Observable<ApiResponse> {
    return this.delete('results', id);
  }

  publishResults(ids: string[]): Observable<ApiResponse> {
    return this.post('results/publish', { resultIds: ids });
  }

  bulkUploadResults(file: File, additionalData?: any): Observable<ApiResponse> {
    return this.upload('results/bulk-upload', file, additionalData);
  }

  generateResultPDF(studentId: string, params?: any): Observable<Blob> {
    const queryParams = this.buildHttpParams(params);
    return this.http.get(`${this.API_URL}/results/pdf/${studentId}`, {
      params: queryParams,
      responseType: 'blob'
    }).pipe(catchError(this.handleError));
  }

  // Analytics
  getOverviewAnalytics(): Observable<ApiResponse> {
    return this.get('analytics/overview');
  }

  getPerformanceAnalytics(params?: QueryParams): Observable<ApiResponse> {
    return this.get('analytics/performance', params);
  }

  getTrendAnalytics(params?: QueryParams): Observable<ApiResponse> {
    return this.get('analytics/trends', params);
  }

  getStudentAnalytics(studentId: string): Observable<ApiResponse> {
    return this.get(`analytics/student/${studentId}`);
  }

  getComparisonAnalytics(params?: QueryParams): Observable<ApiResponse> {
    return this.get('analytics/comparison', params);
  }

  // Student specific methods
  getMyResults(): Observable<ApiResponse> {
    return this.get('student/results');
  }

  getMyProfile(): Observable<ApiResponse> {
    return this.get('student/profile');
  }

  updateMyProfile(profileData: any): Observable<ApiResponse> {
    return this.put('student/profile', '', profileData);
  }

  // Teacher specific methods
  getMySubjects(): Observable<ApiResponse> {
    return this.get('teacher/subjects');
  }

  getMyStudents(params?: QueryParams): Observable<ApiResponse> {
    return this.get('teacher/students', params);
  }

  getSubjectStudents(subjectId: string, params?: QueryParams): Observable<ApiResponse> {
    return this.get(`teacher/subjects/${subjectId}/students`, params);
  }

  // Utility methods
  private buildHttpParams(params?: QueryParams): HttpParams {
    let httpParams = new HttpParams();

    if (params) {
      Object.keys(params).forEach(key => {
        const value = params[key];
        if (value !== null && value !== undefined && value !== '') {
          httpParams = httpParams.set(key, value.toString());
        }
      });
    }

    return httpParams;
  }

  private handleError(error: any): Observable<never> {
    let errorMessage = 'An error occurred';

    if (error.error?.message) {
      errorMessage = error.error.message;
    } else if (error.message) {
      errorMessage = error.message;
    } else if (error.status) {
      switch (error.status) {
        case 401:
          errorMessage = 'Unauthorized access';
          break;
        case 403:
          errorMessage = 'Access forbidden';
          break;
        case 404:
          errorMessage = 'Resource not found';
          break;
        case 500:
          errorMessage = 'Internal server error';
          break;
        default:
          errorMessage = `Error ${error.status}: ${error.statusText}`;
      }
    }

    console.error('API Service Error:', error);
    return throwError(errorMessage);
  }
}
