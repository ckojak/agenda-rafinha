import { Routes, Route } from 'react-router-dom';
import BookingPage from './pages/BookingPage';
import ReturnPage from './pages/ReturnPage';
import AdminPage from './pages/AdminPage';
import PrivacyPage from './pages/PrivacyPage';
import Snowfall from './components/Snowfall';
import ErrorBoundary from './components/ErrorBoundary';

export default function App() {
  return (
    <>
      <Snowfall />
      <ErrorBoundary>
        <Routes>
          <Route path="/" element={<BookingPage />} />
          <Route path="/retorno" element={<ReturnPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/privacidade" element={<PrivacyPage />} />
          <Route path="*" element={<BookingPage />} />
        </Routes>
      </ErrorBoundary>
    </>
  );
}
