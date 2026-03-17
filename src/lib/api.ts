const resolveApiCandidates = (path: string): string[] => {
  const [basePath, query = ""] = path.split("?");
  const patientDoctorAppointmentMatch = basePath.match(
    /^\/(patients|doctors|appointments)(?:\/([^/?]+))?$/
  );

  if (patientDoctorAppointmentMatch) {
    const [, resource, id] = patientDoctorAppointmentMatch;
    if (!id) {
      return [
        `/api/${resource}.php${query ? `?${query}` : ""}`,
        `/api/${resource}${query ? `?${query}` : ""}`,
      ];
    }
    const encodedId = encodeURIComponent(id);
    return [
      `/api/${resource}.php?id=${encodedId}${query ? `&${query}` : ""}`,
      `/api/${resource}/${encodedId}${query ? `?${query}` : ""}`,
    ];
  }

  return [`/api${path}`];
};

const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const candidates = resolveApiCandidates(path);
  let lastError: Error | null = null;

  for (let i = 0; i < candidates.length; i += 1) {
    const url = candidates[i];
    let response: Response;

    try {
      response = await fetch(url, {
        headers: {
          "Content-Type": "application/json",
          ...(init?.headers || {}),
        },
        ...init,
      });
    } catch (error: any) {
      lastError = new Error(error?.message || "Network error");
      continue;
    }

    let payload: any = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (response.ok) {
      return payload as T;
    }

    const message = payload?.message || `Request failed with status ${response.status}`;
    lastError = new Error(message);

    // Allow fallback between PHP and REST routes on common route misses.
    if (response.status === 404 || response.status === 405) {
      continue;
    }

    throw lastError;
  }

  throw lastError || new Error("Request failed");
};

export const apiGet = <T>(path: string) => request<T>(path);

export const apiPost = <T>(path: string, body: unknown) =>
  request<T>(path, { method: "POST", body: JSON.stringify(body) });

export const apiPut = <T>(path: string, body: unknown) =>
  request<T>(path, { method: "PUT", body: JSON.stringify(body) });

export const apiDelete = <T>(path: string) =>
  request<T>(path, { method: "DELETE" });
