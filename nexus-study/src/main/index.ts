import { app, BrowserWindow, Menu } from 'electron';
import { registerDocumentProtocolScheme, registerDocumentProtocolHandler } from './protocol.ts';
import { openDatabase } from './db/connection.ts';
import { registerIpcHandlers, unloadUsedModels } from './ipc/handlers.ts';
import { stopFocusBlock } from './services/focusBlock.ts';
import { DocumentsRepository } from './repositories/documents.repo.ts';
import { getDocumentsDir } from './files/storage.ts';
import { createMainWindow } from './window.ts';
import { initUpdater } from './services/updater.ts';

registerDocumentProtocolScheme();

let mainWindow: BrowserWindow | null = null;

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    app.setName('Nexus Study');
    // Debe ser el appId del instalador: sin él, Windows no muestra los avisos de la app instalada.
    if (app.isPackaged) app.setAppUserModelId('com.nexusstudy.app');
    Menu.setApplicationMenu(null);

    const userDataDir = app.getPath('userData');
    const db = openDatabase(userDataDir);

    const documentsDir = getDocumentsDir(userDataDir);
    registerDocumentProtocolHandler(new DocumentsRepository(db), documentsDir);

    registerIpcHandlers({
      db,
      userDataDir,
      getMainWindow: () => mainWindow,
    });

    mainWindow = createMainWindow();
    mainWindow.on('closed', () => {
      mainWindow = null;
    });

    initUpdater(() => mainWindow);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = createMainWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  // Al cerrar, los modelos que Nexus cargó al conversar salen de la memoria, salvo los que se
  // pidió mantener siempre. Se espera como mucho 3 s: cerrar nunca debe quedarse colgado.
  let releasedModels = false;
  app.on('before-quit', (event) => {
    if (releasedModels) return;
    releasedModels = true;
    stopFocusBlock();
    event.preventDefault();
    void Promise.race([
      unloadUsedModels({ keepForever: true }).catch(() => []),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]).finally(() => app.quit());
  });
}
