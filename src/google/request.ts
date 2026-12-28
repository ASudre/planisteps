export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function requester(token: string) {
  return async function request(url: string, init: RequestInit = {}): Promise<any> {
    const res = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...init.headers,
      },
    });
    if (res.status === 412) {
      throw new ApiError(412, 'This step was changed elsewhere. The list was reloaded, please redo your change.');
    }
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new ApiError(res.status, body?.error?.message ?? `Google error ${res.status}`);
    }
    return res.status === 204 ? null : res.json();
  };
}
