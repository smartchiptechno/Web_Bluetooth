import { useEffect } from 'react';
import logo from './logo.svg';
import './App.css';
import 'bootstrap/dist/css/bootstrap.min.css';
import "bootstrap-icons/font/bootstrap-icons.css";

import AppRoutes from './routes/routes';
import { Toaster } from 'react-hot-toast';
import { Provider } from 'react-redux';
import store from './store/store';
import { disconnectAllBluetoothDevices } from './shared/utils/hardwareCleanup';

function App() {
  useEffect(() => {
    const handleAppClose = () => {
      disconnectAllBluetoothDevices({ immediate: true });
    };

    window.addEventListener('pagehide', handleAppClose);
    window.addEventListener('beforeunload', handleAppClose);
    window.addEventListener('unload', handleAppClose);

    return () => {
      window.removeEventListener('pagehide', handleAppClose);
      window.removeEventListener('beforeunload', handleAppClose);
      window.removeEventListener('unload', handleAppClose);
    };
  }, []);

  return (
    <>
      <Provider store={store}>

        <AppRoutes />
        <Toaster></Toaster>
      </Provider>
    </>
  );
}

export default App;
