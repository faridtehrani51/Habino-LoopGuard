export function printElementInPortal(elementId: string, bodyClasses: string[] = []): void {
  const element = document.getElementById(elementId);
  if (!element) throw new Error(`Print target "${elementId}" was not found.`);

  const portal = document.createElement('main');
  portal.id = 'habino-print-portal';
  portal.dir = 'rtl';
  portal.appendChild(element.cloneNode(true));
  document.body.appendChild(portal);
  document.body.classList.add('habino-print-portal-active', ...bodyClasses);

  let cleanupTimer = 0;
  const cleanup = () => {
    window.removeEventListener('afterprint', cleanup);
    window.clearTimeout(cleanupTimer);
    portal.remove();
    document.body.classList.remove('habino-print-portal-active', ...bodyClasses);
  };

  window.addEventListener('afterprint', cleanup, { once: true });
  cleanupTimer = window.setTimeout(cleanup, 60_000);
  try {
    window.print();
  } catch (error) {
    cleanup();
    throw error;
  }
}
