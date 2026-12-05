import React from 'react';
import toast, { Toast, Toaster, ToastBar, ToastOptions } from 'react-hot-toast';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react';

export interface ToastConfigOptions extends ToastOptions {
  title?: string;
}

/**
 * Robustly extracts the error message from various error shapes (Axios, API response, standard Error, string).
 */
export function extractErrorMessage(
  error: unknown,
  fallback = 'An unexpected error occurred. Please try again.'
): string {
  if (!error) return fallback;

  if (typeof error === 'string') return error;

  const anyErr = error as any;

  // Axios or fetch response data
  if (anyErr.response?.data) {
    const data = anyErr.response.data;
    // Error responses for blob requests arrive as a Blob; prefer caller fallback.
    if (typeof Blob !== 'undefined' && data instanceof Blob) {
      return fallback;
    }
    if (typeof data === 'string' && data.trim()) return data.trim();
    if (typeof data.message === 'string' && data.message.trim()) return data.message.trim();
    if (data.error) {
      if (typeof data.error === 'string' && data.error.trim()) return data.error.trim();
      if (typeof data.error.message === 'string' && data.error.message.trim()) {
        return data.error.message.trim();
      }
    }
    if (Array.isArray(data.errors) && data.errors.length > 0) {
      const messages = data.errors
        .map((e: any) => e.msg || e.message || (typeof e === 'string' ? e : null))
        .filter(Boolean);
      if (messages.length > 0) return messages.join(', ');
    }
  }

  // Normalized API error or standard Error instance
  if (typeof anyErr.message === 'string' && anyErr.message.trim()) {
    return anyErr.message.trim();
  }

  return fallback;
}

/**
 * Extracts a success message from an Axios response, object, or string.
 */
export function extractSuccessMessage(
  responseOrMessage: unknown,
  fallback = 'Action completed successfully.'
): string {
  if (!responseOrMessage) return fallback;

  if (typeof responseOrMessage === 'string') return responseOrMessage;

  const anyRes = responseOrMessage as any;
  if (anyRes.data) {
    if (typeof anyRes.data === 'string' && anyRes.data.trim()) return anyRes.data.trim();
    if (typeof anyRes.data.message === 'string' && anyRes.data.message.trim()) {
      return anyRes.data.message.trim();
    }
  }

  if (typeof anyRes.message === 'string' && anyRes.message.trim()) {
    return anyRes.message.trim();
  }

  return fallback;
}

/**
 * Show a modern, aesthetic error toast with response error binding.
 */
export function showErrorToast(
  error: unknown,
  fallback?: string,
  options?: ToastConfigOptions
): string {
  const message = extractErrorMessage(error, fallback);
  const title = options?.title || 'Action Failed';

  return toast.custom(
    (t: Toast) => (
      <div
        onClick={() => toast.dismiss(t.id)}
        className={`flex items-start gap-3 w-full max-w-sm sm:max-w-md bg-white border border-red-200/80 rounded-xl p-4 shadow-xl shadow-red-500/5 transition-all transform duration-200 cursor-pointer select-none ${
          t.visible
            ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto'
            : 'opacity-0 -translate-y-2 scale-95 pointer-events-none'
        }`}
      >
        <div className="flex-shrink-0 text-red-600 bg-red-50 p-2 rounded-lg">
          <AlertCircle className="w-5 h-5" />
        </div>
        <div className="flex-1 min-w-0 pt-0.5">
          <h4 className="text-sm font-semibold text-slate-900 leading-tight">{title}</h4>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed break-words">{message}</p>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toast.dismiss(t.id);
          }}
          className="flex-shrink-0 p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-md transition-colors"
          aria-label="Close notification"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    ),
    {
      duration: options?.duration ?? 5000,
      id: options?.id,
    }
  );
}

/**
 * Show a modern, aesthetic success toast with response data binding.
 */
export function showSuccessToast(
  responseOrMessage: unknown,
  fallback?: string,
  options?: ToastConfigOptions
): string {
  const message = extractSuccessMessage(responseOrMessage, fallback);
  const title = options?.title || 'Success';

  return toast.custom(
    (t: Toast) => (
      <div
        onClick={() => toast.dismiss(t.id)}
        className={`flex items-start gap-3 w-full max-w-sm sm:max-w-md bg-white border border-emerald-200/80 rounded-xl p-4 shadow-xl shadow-emerald-500/5 transition-all transform duration-200 cursor-pointer select-none ${
          t.visible
            ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto'
            : 'opacity-0 -translate-y-2 scale-95 pointer-events-none'
        }`}
      >
        <div className="flex-shrink-0 text-emerald-600 bg-emerald-50 p-2 rounded-lg">
          <CheckCircle2 className="w-5 h-5" />
        </div>
        <div className="flex-1 min-w-0 pt-0.5">
          <h4 className="text-sm font-semibold text-slate-900 leading-tight">{title}</h4>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed break-words">{message}</p>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toast.dismiss(t.id);
          }}
          className="flex-shrink-0 p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-md transition-colors"
          aria-label="Close notification"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    ),
    {
      duration: options?.duration ?? 4000,
      id: options?.id,
    }
  );
}

/**
 * Show a modern info toast.
 */
export function showInfoToast(
  message: string,
  options?: ToastConfigOptions
): string {
  const title = options?.title || 'Information';

  return toast.custom(
    (t: Toast) => (
      <div
        onClick={() => toast.dismiss(t.id)}
        className={`flex items-start gap-3 w-full max-w-sm sm:max-w-md bg-white border border-sky-200/80 rounded-xl p-4 shadow-xl shadow-sky-500/5 transition-all transform duration-200 cursor-pointer select-none ${
          t.visible
            ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto'
            : 'opacity-0 -translate-y-2 scale-95 pointer-events-none'
        }`}
      >
        <div className="flex-shrink-0 text-sky-600 bg-sky-50 p-2 rounded-lg">
          <Info className="w-5 h-5" />
        </div>
        <div className="flex-1 min-w-0 pt-0.5">
          <h4 className="text-sm font-semibold text-slate-900 leading-tight">{title}</h4>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed break-words">{message}</p>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toast.dismiss(t.id);
          }}
          className="flex-shrink-0 p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-md transition-colors"
          aria-label="Close notification"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    ),
    {
      duration: options?.duration ?? 4000,
      id: options?.id,
    }
  );
}

/**
 * Show a modern warning toast.
 */
export function showWarningToast(
  message: string,
  options?: ToastConfigOptions
): string {
  const title = options?.title || 'Warning';

  return toast.custom(
    (t: Toast) => (
      <div
        onClick={() => toast.dismiss(t.id)}
        className={`flex items-start gap-3 w-full max-w-sm sm:max-w-md bg-white border border-amber-200/80 rounded-xl p-4 shadow-xl shadow-amber-500/5 transition-all transform duration-200 cursor-pointer select-none ${
          t.visible
            ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto'
            : 'opacity-0 -translate-y-2 scale-95 pointer-events-none'
        }`}
      >
        <div className="flex-shrink-0 text-amber-600 bg-amber-50 p-2 rounded-lg">
          <AlertTriangle className="w-5 h-5" />
        </div>
        <div className="flex-1 min-w-0 pt-0.5">
          <h4 className="text-sm font-semibold text-slate-900 leading-tight">{title}</h4>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed break-words">{message}</p>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toast.dismiss(t.id);
          }}
          className="flex-shrink-0 p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-md transition-colors"
          aria-label="Close notification"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    ),
    {
      duration: options?.duration ?? 4500,
      id: options?.id,
    }
  );
}

/**
 * Root Toaster Component configured with clean, sleek defaults.
 * Mount this at the root provider level so that all toasts throughout the application display nicely.
 */
export const AppToaster: React.FC = () => {
  return (
    <Toaster
      position="top-right"
      reverseOrder={false}
      gutter={10}
      containerClassName="z-[99999]"
      toastOptions={{
        duration: 4000,
        style: {
          background: '#ffffff',
          color: '#0f172a',
          fontSize: '13px',
          fontWeight: '500',
          borderRadius: '12px',
          padding: '12px 16px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.08), 0 8px 10px -6px rgba(0, 0, 0, 0.05)',
          maxWidth: '420px',
        },
        success: {
          duration: 3500,
          iconTheme: {
            primary: '#10b981',
            secondary: '#ffffff',
          },
          style: {
            borderLeft: '4px solid #10b981',
          },
        },
        error: {
          duration: 5000,
          iconTheme: {
            primary: '#ef4444',
            secondary: '#ffffff',
          },
          style: {
            borderLeft: '4px solid #ef4444',
          },
        },
      }}
    >
      {(t) => (
        <ToastBar
          toast={t}
          style={{
            ...t.style,
            cursor: 'pointer',
          }}
        >
          {({ icon, message }) => (
            <div
              className="flex items-center gap-2.5 w-full select-none"
              onClick={() => toast.dismiss(t.id)}
              role="button"
              tabIndex={0}
            >
              {icon}
              <div className="flex-1 text-xs sm:text-sm font-medium leading-snug break-words">
                {message}
              </div>
              {t.type !== 'loading' && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toast.dismiss(t.id);
                  }}
                  className="flex-shrink-0 p-1 -mr-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md transition-colors"
                  aria-label="Close notification"
                  title="Close"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </ToastBar>
      )}
    </Toaster>
  );
};

export default toast;
