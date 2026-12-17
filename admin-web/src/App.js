import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from 'react-query';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { I18nProvider } from './i18n';
import { ProtectedRoute } from './components/ProtectedRoute';
import { Layout } from './components/Layout';
import { Login } from './pages/Login';
import { SuperAdminLogin } from './pages/SuperAdminLogin';
import { Dashboard } from './pages/Dashboard';
import { POS } from './pages/POS';
import { Medicines } from './pages/Medicines';
import { Orders } from './pages/Orders';
import { Users } from './pages/Users';
import { Categories } from './pages/Categories';
import { Prescriptions } from './pages/Prescriptions';
import { Inventory } from './pages/Inventory';
import { Reports } from './pages/Reports';
import { Vendors } from './pages/Vendors';
import { PurchaseOrders } from './pages/PurchaseOrders';
import { Distribution } from './pages/Distribution';
import { HRMS } from './pages/HRMS';
import { Settings } from './pages/Settings';
import { Compliance } from './pages/Compliance';
import { SuperAdminDashboard } from './pages/SuperAdminDashboard';
import { SuperAdminBusinesses } from './pages/SuperAdminBusinesses';
import { SuperAdminBusinessDetails } from './pages/SuperAdminBusinessDetails';
import { SuperAdminBusinessForm } from './pages/SuperAdminBusinessForm';
import { getDefaultHomePath } from './utils/menuAccess';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

const HomeRedirect = () => {
  const { user, activeBusinessId } = useAuth();
  return <Navigate to={getDefaultHomePath(user, activeBusinessId)} replace />;
};

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <AuthProvider>
          <Router>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/super-admin/login" element={<SuperAdminLogin />} />
              <Route
                path="/*"
                element={
                  <ProtectedRoute>
                    <Layout>
                      <Routes>
                        <Route path="/" element={<HomeRedirect />} />

                        {/* Business routes governed by Business Owner menu access permissions */}
                        <Route path="/dashboard" element={<ProtectedRoute menuKey="dashboard"><Dashboard /></ProtectedRoute>} />
                        <Route path="/pos" element={<ProtectedRoute menuKey="pos"><POS /></ProtectedRoute>} />
                        <Route path="/medicines" element={<ProtectedRoute menuKey="medicines"><Medicines /></ProtectedRoute>} />
                        <Route path="/orders" element={<ProtectedRoute menuKey="orders"><Orders /></ProtectedRoute>} />
                        <Route path="/users" element={<ProtectedRoute menuKey="users"><Users /></ProtectedRoute>} />
                        <Route path="/prescriptions" element={<ProtectedRoute menuKey="prescriptions"><Prescriptions /></ProtectedRoute>} />
                        <Route path="/inventory" element={<ProtectedRoute menuKey="inventory"><Inventory /></ProtectedRoute>} />
                        <Route path="/vendors" element={<ProtectedRoute menuKey="vendors"><Vendors /></ProtectedRoute>} />
                        <Route path="/purchase-orders" element={<ProtectedRoute menuKey="purchase-orders"><PurchaseOrders /></ProtectedRoute>} />
                        <Route path="/distribution" element={<ProtectedRoute menuKey="distribution"><Distribution /></ProtectedRoute>} />
                        <Route path="/hrms" element={<ProtectedRoute menuKey="hrms"><HRMS /></ProtectedRoute>} />
                        <Route path="/categories" element={<ProtectedRoute menuKey="categories"><Categories /></ProtectedRoute>} />
                        <Route path="/reports" element={<ProtectedRoute menuKey="reports"><Reports /></ProtectedRoute>} />
                        <Route path="/compliance" element={<ProtectedRoute menuKey="compliance"><Compliance /></ProtectedRoute>} />
                        <Route path="/settings" element={<ProtectedRoute menuKey="settings"><Settings /></ProtectedRoute>} />

                        {/* Super Admin Routes */}
                        <Route path="/super-admin" element={<Navigate to="/super-admin/dashboard" replace />} />
                        <Route
                          path="/super-admin/dashboard"
                          element={
                            <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
                              <SuperAdminDashboard />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/super-admin/businesses"
                          element={
                            <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
                              <SuperAdminBusinesses />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/super-admin/businesses/create"
                          element={
                            <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
                              <SuperAdminBusinessForm />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/super-admin/businesses/:businessId"
                          element={
                            <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
                              <SuperAdminBusinessDetails />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/super-admin/businesses/:businessId/edit"
                          element={
                            <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
                              <SuperAdminBusinessForm />
                            </ProtectedRoute>
                          }
                        />
                      </Routes>
                    </Layout>
                  </ProtectedRoute>
                }
              />
            </Routes>
          </Router>
        </AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

export default App;
