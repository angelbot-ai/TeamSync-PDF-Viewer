/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 */
/**
 * Drop-in replacement for Legacy WebViewer wrapper.
 */
export default function WebViewer(options, viewerElement) {
  return new Promise((resolve, reject) => {
    // 1. Create the iframe
    const iframe = document.createElement('iframe');
    iframe.style.width = '100%';
    iframe.style.height = '100%';
    iframe.style.border = 'none';
    
    // 2. Construct the URL to our built Vite app (index.html), rejecting unsafe URL schemes
    const rawStr = String(options.path || '/lib');
    let cleanedPath = '';
    for (let i = 0; i < rawStr.length; i++) {
      const code = rawStr.charCodeAt(i);
      if (code >= 0x20 && code !== 0x7f) cleanedPath += rawStr[i];
    }
    const rawPath = cleanedPath.trim();
    if (/^(javascript|vbscript|data|file):/i.test(rawPath.replace(/\s+/g, ''))) {
      reject(new Error('Unsafe viewer path scheme'));
      return;
    }
    const basePath = rawPath.replace(/\/+$/, '') || '/lib';
    iframe.src = `${basePath}/index.html`;
    viewerElement.appendChild(iframe);

    // SEC-03: Determine target origin from iframe URL to avoid wildcard '*' targetOrigin
    let targetOrigin = '*';
    try {
      const parsedUrl = new URL(iframe.src, window.location.href);
      if (parsedUrl.origin && parsedUrl.origin !== 'null') {
        targetOrigin = parsedUrl.origin;
      }
    } catch {}

    // 3. Establish the Mock Legacy Instance API
    const instance = {
      iframeWindow: iframe.contentWindow,
      UI: {
        setTheme: (theme) => iframe.contentWindow.postMessage({ type: 'UI_SET_THEME', theme }, targetOrigin),
        openElements: (elements) => iframe.contentWindow.postMessage({ type: 'UI_OPEN_ELEMENTS', elements }, targetOrigin),
        closeElements: (elements) => iframe.contentWindow.postMessage({ type: 'UI_CLOSE_ELEMENTS', elements }, targetOrigin),
        enableElements: (elements) => iframe.contentWindow.postMessage({ type: 'UI_OPEN_ELEMENTS', elements }, targetOrigin),
        disableElements: (elements) => iframe.contentWindow.postMessage({ type: 'UI_CLOSE_ELEMENTS', elements }, targetOrigin),
        setActiveLeftPanel: (panel) => iframe.contentWindow.postMessage({ type: 'UI_SET_ACTIVE_LEFT_PANEL', panel }, targetOrigin)
      },
      Core: {
        annotationManager: {
          exportAnnotations: () => {
            return new Promise((res, rej) => {
              let timeoutId;
              const listener = (event) => {
                if (event.source !== iframe.contentWindow) return;
                if (targetOrigin !== '*' && event.origin !== targetOrigin) return;
                if (event.data.type === 'EXPORT_ANNOTATIONS_RESULT') {
                  clearTimeout(timeoutId);
                  window.removeEventListener('message', listener);
                  res(event.data.annotations);
                }
              };
              timeoutId = setTimeout(() => {
                window.removeEventListener('message', listener);
                rej(new Error('Export annotations timed out after 30 seconds'));
              }, 30000);
              window.addEventListener('message', listener);
              iframe.contentWindow.postMessage({ type: 'CORE_EXPORT_ANNOTATIONS' }, targetOrigin);
            });
          }
        },
        documentViewer: {
          getDocument: () => ({
            getFileData: () => {
              return new Promise((res, rej) => {
                let timeoutId;
                const listener = (event) => {
                  if (event.source !== iframe.contentWindow) return;
                  if (targetOrigin !== '*' && event.origin !== targetOrigin) return;
                  if (event.data.type === 'GET_FILE_DATA_RESULT') {
                    clearTimeout(timeoutId);
                    window.removeEventListener('message', listener);
                    res(event.data.data);
                  }
                };
                timeoutId = setTimeout(() => {
                  window.removeEventListener('message', listener);
                  rej(new Error('Get file data timed out after 30 seconds'));
                }, 30000);
                window.addEventListener('message', listener);
                iframe.contentWindow.postMessage({ type: 'CORE_GET_FILE_DATA' }, targetOrigin);
              });
            }
          })
        }
      }
    };

    // Wait for the React app inside the iframe to signal it is ready
    let initTimeoutId;
    const messageListener = (event) => {
      if (event.source !== iframe.contentWindow) return;
      if (targetOrigin !== '*' && event.origin !== targetOrigin) return;
      
      if (event.data === 'VIEWER_READY') {
        // Prepare options (stringify regexes since they can't be cloned directly via postMessage)
        const serializedOptions = {
          ...options,
          regexRedactions: options.regexRedactions 
            ? options.regexRedactions.map(r => r.toString()) 
            : []
        };
        
        iframe.contentWindow.postMessage({ 
          type: 'INIT', 
          options: serializedOptions 
        }, targetOrigin);
      } else if (event.data === 'VIEWER_INITIALIZED') {
        clearTimeout(initTimeoutId);
        window.removeEventListener('message', messageListener);
        resolve(instance);
      }
    };
    
    initTimeoutId = setTimeout(() => {
      window.removeEventListener('message', messageListener);
      reject(new Error('WebViewer initialization timed out after 60 seconds'));
    }, 60000);
    window.addEventListener('message', messageListener);
  });
}
