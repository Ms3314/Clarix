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

export default api;