export interface ApiErrorDetail {
  field?: string;
  message: string;
}

export interface ApiErrorResponse {
  status: "error";
  code: string;
  message: string;
  details?: ApiErrorDetail[];
  timestamp: string;
  requestId?: string;
}

export interface ApiSuccessResponse<T> {
  status: "success";
  data: T;
  timestamp: string;
}
