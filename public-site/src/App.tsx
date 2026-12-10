import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';
import { StatisticsPage } from './pages/StatisticsPage';
import { RequestPage } from './pages/RequestPage';
import { TrackPage } from './pages/TrackPage';
import { DecisionsPage } from './pages/DecisionsPage';
import { BenefitsPage } from './pages/BenefitsPage';
import { MyDataPage } from './pages/MyDataPage';

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="request" element={<RequestPage />} />
        <Route path="track" element={<TrackPage />} />
        <Route path="decisions" element={<DecisionsPage />} />
        <Route path="statistics" element={<StatisticsPage />} />
        <Route path="benefits" element={<BenefitsPage />} />
        <Route path="my-data" element={<MyDataPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}