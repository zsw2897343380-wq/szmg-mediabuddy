/** 统一后端响应包装（code / msg / data） */
export interface ApiResponse<T> {
  code: number;
  msg?: string;
  data: T;
}

/** 统一分页响应结构（total / rows） */
export interface PageResult<T> {
  code?: number;
  msg?: string;
  total: number;
  rows: T[];
}

export type QueryValue = string | number | boolean | null | undefined;

export type QueryParams = Record<string, QueryValue>;
