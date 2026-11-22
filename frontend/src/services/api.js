/**
 * VerifyMesh API Client
 * Provides a clean abstraction for calling the Flask REST API.
 */

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

class ApiClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
  }

  getAuthHeader() {
    const token = localStorage.getItem('verifymesh_token') || sessionStorage.getItem('verifymesh_token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  async request(endpoint, options = {}) {
    const url = `${this.baseUrl}${endpoint}`;
    const { background = false, headers: customHeaders = {}, ...fetchOptions } = options;
    const isFormData = typeof FormData !== 'undefined' && fetchOptions.body instanceof FormData;
    const headers = {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...this.getAuthHeader(),
      ...(background ? { 'X-Background-Poll': 'true' } : {}),
      ...customHeaders,
    };

    try {
      const response = await fetch(url, {
        ...fetchOptions,
        headers,
      });

      const contentType = response.headers.get('content-type');
      let data = null;
      if (contentType && contentType.includes('application/json')) {
        data = await response.json();
      } else {
        const text = await response.text();
        data = { message: text };
      }

      if (!response.ok) {
        const errorMessage = data?.error || data?.message || `Request failed with status ${response.status}`;
        const isAuthEndpoint = endpoint.startsWith('/auth/login') || endpoint.startsWith('/auth/google') || endpoint.startsWith('/auth/logout');
        if (response.status === 401 && !isAuthEndpoint && typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('verifymesh:session-expired', {
              detail: {
                message: errorMessage,
                code: data?.code || 'SESSION_EXPIRED',
              },
            })
          );
        }
        const error = new Error(errorMessage);
        error.status = response.status;
        error.data = data;
        throw error;
      }

      return data;
    } catch (err) {
      if (err.name === 'TypeError' && err.message.includes('fetch')) {
        // Network connection error
        const netErr = new Error('Unable to connect to VerifyMesh server. Please verify the backend is running.');
        netErr.status = 503;
        throw netErr;
      }
      throw err;
    }
  }

  get(endpoint, options = {}) {
    return this.request(endpoint, { method: 'GET', ...options });
  }

  post(endpoint, body, options = {}) {
    return this.request(endpoint, {
      method: 'POST',
      body: JSON.stringify(body),
      ...options,
    });
  }

  put(endpoint, body, options = {}) {
    return this.request(endpoint, {
      method: 'PUT',
      body: JSON.stringify(body),
      ...options,
    });
  }

  patch(endpoint, body, options = {}) {
    return this.request(endpoint, {
      method: 'PATCH',
      body: JSON.stringify(body),
      ...options,
    });
  }

  delete(endpoint, options = {}) {
    return this.request(endpoint, {
      method: 'DELETE',
      ...options,
    });
  }

  uploadWithProgress(method, endpoint, formData, onProgress) {
    const url = `${this.baseUrl}${endpoint}`;
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open(method, url, true);
      const authHeaders = this.getAuthHeader();
      Object.entries(authHeaders).forEach(([k, v]) => xhr.setRequestHeader(k, v));

      if (xhr.upload && typeof onProgress === 'function') {
        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable) {
            onProgress(Math.round((evt.loaded / evt.total) * 100));
          }
        };
      }

      xhr.onload = () => {
        let data = {};
        try {
          data = JSON.parse(xhr.responseText || '{}');
        } catch {
          data = { message: xhr.responseText };
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(data);
        } else {
          const err = new Error(data?.error || data?.message || `Upload failed (${xhr.status})`);
          err.status = xhr.status;
          err.data = data;
          reject(err);
        }
      };

      xhr.onerror = () => {
        const netErr = new Error('Unable to connect to VerifyMesh server during upload.');
        netErr.status = 503;
        reject(netErr);
      };

      xhr.send(formData);
    });
  }

  async fetchDocumentBlob(endpoint) {
    const url = `${this.baseUrl}${endpoint}`;
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        ...this.getAuthHeader(),
      },
    });
    if (!response.ok) {
      let msg = `Unable to load document (${response.status})`;
      try {
        const errData = await response.json();
        msg = errData?.error || errData?.message || msg;
      } catch {
        // ignore non-JSON
      }
      const err = new Error(msg);
      err.status = response.status;
      throw err;
    }
    const blob = await response.blob();
    return {
      blob,
      contentType: response.headers.get('content-type') || 'application/octet-stream',
    };
  }
}

export const api = new ApiClient(API_BASE_URL);
