import axios from 'axios';
import { queryClient } from '@/lib/queryClient';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:8000',
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('clarix_token'); // ✅ changed

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('clarix_token'); // ✅ clear token on 401
      queryClient.clear();
      // Public pages (demo landing) keep working with a stale token; only the token is cleared.
      if (!window.location.pathname.startsWith('/demo')) window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);

// POST that reads a server-sent event stream. `onEvents` gets the events of each network chunk together.
export async function postStream(url, body, onEvents) {
  let response;
  try {
    response = await api.post(url, body, { adapter: 'fetch', responseType: 'stream' });
  } catch (error) {
    // The error body arrives as a stream too; turn it back into JSON so callers can read `detail`.
    if (error.response?.data instanceof ReadableStream) {
      error.response.data = await new Response(error.response.data).json().catch(() => null);
    }
    throw error;
  }

  const reader = response.data.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    const parts = (buffer + value).split('\n\n');
    buffer = parts.pop();
    const events = parts.filter((p) => p.startsWith('data: ')).map((p) => JSON.parse(p.slice(6)));
    if (events.length) onEvents(events);
  }
}

export default api;