import '@fontsource-variable/archivo/wdth.css'
import './styles.css'
import { MotionConfig } from 'motion/react'
import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Route, Routes } from 'react-router'

// Split by page, so a customer on mobile data does not download the staff screens.
const Home = lazy(() => import('./pages/Home.tsx'))
const Account = lazy(() => import('./pages/Account.tsx'))
const Join = lazy(() => import('./pages/Join.tsx'))
const Ticket = lazy(() => import('./pages/Ticket.tsx'))
const Desk = lazy(() => import('./pages/Desk.tsx'))
const Queue = lazy(() => import('./pages/Queue.tsx'))
const Settings = lazy(() => import('./pages/Settings.tsx'))
const Poster = lazy(() => import('./pages/Poster.tsx'))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <Suspense>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/signup" element={<Account key="signup" mode="signup" />} />
            <Route path="/login" element={<Account key="login" mode="login" />} />
            <Route path="/q/:slug" element={<Join />} />
            <Route path="/t/:token" element={<Ticket />} />
            <Route path="/desk" element={<Desk />}>
              <Route index element={<Queue />} />
              <Route path="settings" element={<Settings />} />
              <Route path="poster" element={<Poster />} />
            </Route>
            <Route
              path="*"
              element={
                <main className="message">
                  <h1>This page does not exist</h1>
                  <p>Check the link, or start from the home page.</p>
                  <Link className="button" to="/">Go to the home page</Link>
                </main>
              }
            />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </MotionConfig>
  </StrictMode>,
)
