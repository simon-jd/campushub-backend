import type { NextFunction, Request, Response } from 'express';
import type { ErrorResponse } from '../types/reservation';
import { isRecord } from '../validation/reservation.validation';

// NoSQL-injection and parameter-pollution guard. A key that starts with `$` is a MongoDB query
// operator, a `.` addresses a nested path, and the three prototype keys enable prototype
// pollution; none of them is ever a legitimate CampusHub field. Requests carrying them are
// rejected rather than silently stripped: stripping would change what the client asked for, and
// Express 5 recomputes `req.query` from the URL on every read, so query mutations do not stick.
const PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
// Real payloads are flat; the cap keeps the walk cheap for hostile, deeply nested JSON.
const MAX_DEPTH = 8;

export function rejectUnsafeInput<P>(
  request: Request<P, ErrorResponse, unknown>,
  response: Response<ErrorResponse>,
  next: NextFunction,
): void {
  const problem = describeQueryProblem(request.query) ?? describeBodyProblem(request.body);
  if (problem !== null) {
    response.status(400).json({ code: 'VALIDATION_ERROR', message: problem });
    return;
  }
  next();
}

function describeQueryProblem(query: unknown): string | null {
  if (!isRecord(query)) return null;
  for (const [key, value] of Object.entries(query)) {
    if (isUnsafeKey(key)) return 'Query parameter names must not contain $ or . characters.';
    // HTTP parameter pollution: `?status=A&status=B` arrives as an array.
    if (typeof value !== 'string') return 'Each query parameter may appear only once.';
  }
  return null;
}

function describeBodyProblem(body: unknown): string | null {
  const pending: { value: unknown; depth: number }[] = [{ value: body, depth: 0 }];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const { value, depth } = next;
    if (typeof value !== 'object' || value === null) continue;
    if (depth >= MAX_DEPTH) return 'The JSON body is nested too deeply.';
    const entries: [string, unknown][] = Array.isArray(value)
      ? value.map((item: unknown): [string, unknown] => ['', item])
      : Object.entries(value);
    for (const [key, child] of entries) {
      if (isUnsafeKey(key)) {
        return 'JSON field names must not start with $, contain ., or name an object prototype.';
      }
      pending.push({ value: child, depth: depth + 1 });
    }
  }
  return null;
}

function isUnsafeKey(key: string): boolean {
  return key.startsWith('$') || key.includes('.') || PROTOTYPE_KEYS.has(key);
}
