import { lazy, Suspense, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './context/Auth'
import { AccessibilityPanel, AdminShell, DemoModeBanner, MobileShell, NotificationWatcher } from './components/layout'
import { Loading } from './components/ui'
import type { Role } from './lib/types'
import { homeFor } from './lib/routes'

import Welcome from './pages/auth/Welcome'
import Login from './pages/auth/Login'
import Register from './pages/auth/Register'
import PatientHome from './pages/patient/Home'
import SearchPage from './pages/patient/Search'
import NurseProfilePage from './pages/patient/NurseProfile'
import BookingNew from './pages/patient/BookingNew'
import BookingList from './pages/shared/BookingList'
import BookingDetailPage from './pages/shared/BookingDetail'
import ProfilePage from './pages/shared/Profile'
import AccessibilitySettings from './pages/shared/AccessibilitySettings'
import Notifications from './pages/shared/Notifications'
import Messages from './pages/shared/Messages'
import Chat from './pages/shared/Chat'
import SignLanguage from './pages/shared/SignLanguage'
import Reports from './pages/shared/Reports'
import NurseDashboard from './pages/nurse/Dashboard'
import NurseRequests from './pages/nurse/Requests'
import NurseMissions from './pages/nurse/Missions'
import NurseProfileEdit from './pages/nurse/ProfileEdit'

const AdminOverview = lazy(() => import('./pages/admin/Overview'))
const AdminPatients = lazy(() => import('./pages/admin/Patients'))
const AdminNurses = lazy(() => import('./pages/admin/Nurses'))
const AdminBookings = lazy(() => import('./pages/admin/Bookings'))
const AdminServices = lazy(() => import('./pages/admin/Services'))
const AdminPayments = lazy(() => import('./pages/admin/Payments'))
const AdminReports = lazy(() => import('./pages/admin/Reports'))
const AdminAI = lazy(() => import('./pages/admin/AiManagement'))
const AdminInclusion = lazy(() => import('./pages/admin/Inclusion'))
const AdminSettings = lazy(() => import('./pages/admin/Settings'))


function Protected({ role, children }: { role: Role; children: ReactNode }) {
  const { loading, profile } = useAuth()
  if (loading) return <Loading />
  if (!profile) return <Navigate to="/login" replace />
  if (profile.role !== role) return <Navigate to={homeFor(profile.role)} replace />
  return <>{children}</>
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { loading, profile, patient, nurse } = useAuth()
  if (loading) return <Loading />
  // a user whose registration is incomplete stays on the register flow
  if (profile && (profile.role === 'admin' || patient || nurse)) return <Navigate to={homeFor(profile.role)} replace />
  return <>{children}</>
}

function sharedRoutes(role: 'patient' | 'nurse') {
  return (
    <>
      <Route path="bookings" element={<BookingList role={role} />} />
      <Route path="bookings/:id" element={<BookingDetailPage role={role} />} />
      <Route path="messages" element={<Messages role={role} />} />
      <Route path="messages/:id" element={<Chat role={role} />} />
      <Route path="sign-language" element={<SignLanguage role={role} />} />
      <Route path="reports" element={<Reports />} />
      <Route path="notifications" element={<Notifications />} />
      <Route path="accessibility" element={<AccessibilitySettings />} />
    </>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <DemoModeBanner />
      <NotificationWatcher />
      <AccessibilityPanel />
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/" element={<PublicOnly><Welcome /></PublicOnly>} />
          <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />
          <Route path="/register" element={<PublicOnly><Register /></PublicOnly>} />

          <Route path="/patient" element={<Protected role="patient"><MobileShell role="patient" /></Protected>}>
            <Route index element={<PatientHome />} />
            <Route path="search" element={<SearchPage />} />
            <Route path="nurses/:id" element={<NurseProfilePage />} />
            <Route path="book/:nurseId" element={<BookingNew />} />
            <Route path="profile" element={<ProfilePage role="patient" />} />
            {sharedRoutes('patient')}
          </Route>

          <Route path="/nurse" element={<Protected role="nurse"><MobileShell role="nurse" /></Protected>}>
            <Route index element={<NurseDashboard />} />
            <Route path="requests" element={<NurseRequests />} />
            <Route path="requests/:id" element={<BookingDetailPage role="nurse" />} />
            <Route path="missions" element={<NurseMissions />} />
            <Route path="missions/:id" element={<BookingDetailPage role="nurse" />} />
            <Route path="profile" element={<ProfilePage role="nurse" />} />
            <Route path="profile/edit" element={<NurseProfileEdit />} />
            {sharedRoutes('nurse')}
          </Route>

          <Route path="/admin" element={<Protected role="admin"><AdminShell /></Protected>}>
            <Route index element={<AdminOverview />} />
            <Route path="patients" element={<AdminPatients />} />
            <Route path="nurses" element={<AdminNurses />} />
            <Route path="bookings" element={<AdminBookings />} />
            <Route path="services" element={<AdminServices />} />
            <Route path="payments" element={<AdminPayments />} />
            <Route path="reports" element={<AdminReports />} />
            <Route path="ai" element={<AdminAI />} />
            <Route path="inclusion" element={<AdminInclusion />} />
            <Route path="settings" element={<AdminSettings />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
