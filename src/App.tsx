import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import AdminLayout from './layouts/AdminLayout';
import DemoPage from './pages/DemoPage';
import MemberListPage from './pages/MemberListPage';
import MemberFormPage from './pages/MemberFormPage';
import TagTreePage from './pages/TagTreePage';
import QuoteEditPage from './pages/QuoteEditPage';

/**
 * 路由。#2410 报价单编辑页：/sales/quotes/new?lead_id= 与 /sales/quotes/:id/edit。
 * 模板示例页保留在 /admin 下。真实接入时把 MSW 换成真实 API（见 README 集成点）。
 */
export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AdminLayout />}>
          <Route path="/admin/demo" element={<DemoPage />} />
          <Route path="/admin/members" element={<MemberListPage />} />
          <Route path="/admin/members/new" element={<MemberFormPage />} />
          <Route path="/admin/tags" element={<TagTreePage />} />
          <Route path="/sales/quotes/new" element={<QuoteEditPage />} />
          <Route path="/sales/quotes/:id/edit" element={<QuoteEditPage />} />
          <Route path="*" element={<Navigate to="/admin/demo" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
