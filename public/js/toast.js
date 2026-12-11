/**
 * Animated toast notification manager.
 */
const TOAST_ICONS = {
  success: '✓',
  error: '!',
  info: 'i',
  warning: '⚠',
};

const TOAST_COLORS = {
  success: '#10b981',
  error: '#ef4444',
  info: '#22d3ee',
  warning: '#f59e0b',
};

export function showToast(message, type = 'info', title = '') {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const defaultTitle = {
    success: 'Success',
    error: 'Action Failed',
    info: 'Update',
    warning: 'Notice',
  }[type] || 'Notice';

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;

  const iconBadge = document.createElement('span');
  iconBadge.style.cssText = `
    width: 22px; height: 22px; border-radius: 6px;
    display: grid; place-items: center; font-weight: 700; font-size: 12px;
    flex-shrink: 0; color: #03111c; background: ${TOAST_COLORS[type] || TOAST_COLORS.info};
  `;
  iconBadge.textContent = TOAST_ICONS[type] || 'i';

  const body = document.createElement('div');
  body.className = 'toast-body';

  const titleEl = document.createElement('div');
  titleEl.className = 'toast-title';
  titleEl.textContent = title || defaultTitle;

  const msgEl = document.createElement('div');
  msgEl.className = 'toast-msg';
  msgEl.textContent = message;

  body.appendChild(titleEl);
  body.appendChild(msgEl);

  const closeBtn = document.createElement('button');
  closeBtn.className = 'btn btn-ghost btn-icon';
  closeBtn.style.cssText = 'width:24px;height:24px;padding:0;font-size:15px;';
  closeBtn.textContent = '×';
  closeBtn.setAttribute('aria-label', 'Close notification');

  const removeToast = () => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(12px)';
    toast.style.transition = 'all 180ms ease';
    setTimeout(() => toast.remove(), 180);
  };

  closeBtn.addEventListener('click', removeToast);

  toast.appendChild(iconBadge);
  toast.appendChild(body);
  toast.appendChild(closeBtn);
  container.appendChild(toast);

  setTimeout(removeToast, 4200);
}
