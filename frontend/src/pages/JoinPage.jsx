import { useState, useEffect } from 'react'
import PageLoader from '@/components/PageLoader'
import { useParams, useNavigate } from 'react-router-dom'
import { CheckCircle, Clock, LogIn, XCircle, Users, Globe, Lock, BookOpen, HelpCircle, Megaphone, GraduationCap } from 'lucide-react'
import api from '@/lib/api'
import { refreshClassroomList } from '@/lib/queries'
import { toast } from 'sonner'
import ThemeToggle from '@/components/ThemeToggle'

const FEATURE_ICONS = {
  resources_enabled: { icon: BookOpen, label: 'Resources', color: 'text-emerald-600 bg-emerald-50' },
  quizzes_enabled: { icon: HelpCircle, label: 'Quizzes', color: 'text-teal-600 bg-teal-50' },
  announcements_enabled: { icon: Megaphone, label: 'Announcements', color: 'text-amber-600 bg-amber-50' },
}

export default () => {
  const { code } = useParams()
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [classInfo, setClassInfo] = useState(null)
  const [joinState, setJoinState] = useState(null)
  const [joinMessage, setJoinMessage] = useState('')
  const [token, setToken] = useState(null)

  useEffect(() => {
    const t = localStorage.getItem('clarix_token')
    setToken(t)
    fetchClassInfo()
  }, [])

  const fetchClassInfo = async () => {
    try {
      const res = await api.get(`/classrooms/info/${code}`)
      setClassInfo(res.data)
    } catch (err) {
      toast.error('Invalid or expired invite link')
      setJoinState('error')
      setJoinMessage('This invite link is invalid or has expired.')
    } finally {
      setLoading(false)
    }
  }

  const handleJoin = async () => {
    setJoinState('joining')
    try {
      const res = await api.post('/classrooms/join', { invite_code: code })
      refreshClassroomList()
      setJoinMessage(res.data.message)
      setJoinState(res.data.status === 'approved' ? 'success' : 'pending')
    } catch (err) {
      const detail = err.response?.data?.detail || 'Failed to join classroom'
      setJoinMessage(detail)
      if (err.response?.status === 401) {
        localStorage.removeItem('clarix_token')
        setToken(null)
        setJoinState(null)
      } else {
        setJoinState('error')
      }
      toast.error(detail)
    }
  }

  const handleLogin = () => {
    localStorage.setItem('join_redirect', code)
    navigate('/login')
  }

  const colors = ['#4a7c59', '#7c4a4a', '#4a5f7c', '#7c6a4a', '#4a6b7c', '#6a4a7c']
  const fallbackColor = classInfo ? colors[classInfo.id % colors.length] : '#4a7c59'

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <ThemeToggle floating />
        <PageLoader label="Loading" />
      </div>
    )
  }

  if (joinState === 'success' || joinState === 'pending') {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4 select-none">
      <ThemeToggle floating />
        <div className="w-full max-w-md bg-card rounded-2xl border border-border shadow-sm p-8 text-center">
          <div className="w-16 h-16 mx-auto mb-5 rounded-full flex items-center justify-center bg-muted">
            {joinState === 'success' ? (
              <CheckCircle className="w-6 h-6 text-brand" />
            ) : (
              <Clock className="w-6 h-6 text-amber-500" />
            )}
          </div>
          <h1 className="text-xl font-semibold text-foreground mb-2">
            {joinState === 'success' ? 'Welcome!' : 'Request Sent'}
          </h1>
          <p className="text-sm text-muted-foreground mb-6">{joinMessage}</p>
          <button
            onClick={() => navigate('/dashboard')}
            className="w-full px-6 py-2.5 text-sm font-semibold rounded-xl bg-primary text-white hover:bg-[#3d6b4c] transition-all cursor-pointer"
          >
            Go to Dashboard
          </button>
        </div>
      </div>
    )
  }

  const showJoinButton = token && joinState !== 'error' && classInfo
  const showLoginButton = !token && joinState !== 'error' && classInfo

  const enabledFeatures = classInfo
    ? Object.entries(FEATURE_ICONS).filter(([key]) => classInfo[key]).map(([, v]) => v)
    : []

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4 select-none">
      <ThemeToggle floating />
      <div className="w-full max-w-xl bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
        {/* Clarix Brand Header */}
        <div className="px-6 sm:px-8 pt-6 pb-4 flex items-center gap-2.5 border-b border-border">
          <img src="/icon.png" className="w-7 h-7 object-contain" />
          <span className="font-bold text-sm tracking-tight text-soft">Clarix</span>
        </div>

        {/* Banner */}
        <div className="h-40 sm:h-48 relative overflow-hidden bg-border">
          {classInfo?.banner ? (
            <img
              src={classInfo.banner}
              alt=""
              className="w-full h-full object-cover"
              onError={(e) => {
                e.target.style.display = 'none'
                e.target.parentElement.style.background = `linear-gradient(135deg, ${fallbackColor}, ${fallbackColor}dd)`
              }}
            />
          ) : (
            <div className="w-full h-full" style={{ background: `linear-gradient(135deg, ${fallbackColor}, ${fallbackColor}dd)` }} />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-black/10 to-transparent" />

          {/* Visibility badge on banner */}
          {classInfo && (
            <div className="absolute top-3 right-3">
              <span className={`inline-flex items-center gap-1 text-2xs font-bold uppercase tracking-widest px-2.5 py-1 rounded-lg backdrop-blur-sm ${
                classInfo.is_public
                  ? 'text-white bg-card/20'
                  : 'text-amber-200 bg-amber-900/30'
              }`}>
                {classInfo.is_public ? <Globe className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                {classInfo.is_public ? 'Public' : 'Private'}
              </span>
            </div>
          )}
        </div>

        {/* Content */}
        {classInfo ? (
          <div className="p-6 sm:p-8 space-y-6">
            {/* Title & Teacher */}
            <div>
              <h1 className="text-2xl sm:text-3xl font-semibold text-foreground leading-tight mb-3">
                {classInfo.name}
              </h1>

              {/* Teacher info */}
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full overflow-hidden bg-muted flex items-center justify-center shrink-0 border border-border">
                  {classInfo.teacher_profile_picture ? (
                    <img src={classInfo.teacher_profile_picture} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-sm font-bold text-brand">
                      {(classInfo.teacher_name || 'T').charAt(0)}
                    </span>
                  )}
                </div>
                <div>
                  <p className="text-sm font-semibold text-soft">
                    {classInfo.teacher_name || 'Teacher'}
                  </p>
                  <div className="flex items-center gap-1 text-2xs text-amber-600 font-semibold">
                    <GraduationCap className="w-3 h-3" />
                    <span>Instructor</span>
                  </div>
                </div>
              </div>

              {/* Co-teachers */}
              {classInfo.co_teachers?.length > 0 && (
                <div className="flex items-center gap-2 mt-3 pt-3 border-t border-border">
                  <span className="text-2xs text-muted-foreground font-medium">Co-teachers:</span>
                  <div className="flex items-center gap-1.5">
                    {classInfo.co_teachers.map((ct) => (
                      <div key={ct.id} className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-surface border border-border">
                        <div className="w-5 h-5 rounded-full bg-muted flex items-center justify-center overflow-hidden">
                          {ct.profile_picture_url ? (
                            <img src={ct.profile_picture_url} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <span className="text-2xs font-bold text-muted-foreground">{ct.username.charAt(0)}</span>
                          )}
                        </div>
                        <span className="text-2xs font-medium text-soft">{ct.username}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Subject + Students row */}
            <div className="flex flex-wrap items-center gap-3">
              {classInfo.subject && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-muted text-soft border border-border">
                  <BookOpen className="w-3.5 h-3.5 text-muted-foreground" />
                  {classInfo.subject}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-muted-foreground bg-surface border border-border">
                <Users className="w-3.5 h-3.5" />
                {classInfo.student_count || 0} {classInfo.student_count === 1 ? 'student' : 'students'}
              </span>
            </div>

            {/* Description */}
            {classInfo.description && (
              <div className="bg-background rounded-xl border border-border p-4">
                <p className="text-sm text-soft leading-relaxed">
                  {classInfo.description}
                </p>
              </div>
            )}

            {/* Feature Flags */}
            {enabledFeatures.length > 0 && (
              <div>
                <h4 className="text-2xs font-bold uppercase tracking-widest text-muted-foreground mb-3">
                  Classroom Features
                </h4>
                <div className="flex flex-wrap gap-2">
                  {enabledFeatures.map(({ icon: Icon, label, color }) => (
                    <span
                      key={label}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border ${color} border-current/10`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {label}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Action Button */}
            <div className="pt-2">
              {joinState === 'joining' ? (
                <button
                  disabled
                  className="w-full px-6 py-3 text-sm font-semibold rounded-xl bg-border text-muted-foreground flex items-center justify-center gap-2 cursor-not-allowed"
                >
                  <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  Joining...
                </button>
              ) : showJoinButton ? (
                <button
                  onClick={handleJoin}
                  className="w-full px-6 py-3 text-sm font-semibold rounded-xl bg-primary text-white hover:bg-[#3d6b4c] transition-all cursor-pointer active:scale-[0.98]"
                >
                  Join Class
                </button>
              ) : showLoginButton ? (
                <button
                  onClick={handleLogin}
                  className="w-full px-6 py-3 text-sm font-semibold rounded-xl bg-primary text-white hover:bg-[#3d6b4c] transition-all cursor-pointer active:scale-[0.98] flex items-center justify-center gap-2"
                >
                  <LogIn className="w-4 h-4" />
                  Sign In to Join
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="p-8 text-center">
            <div className="w-16 h-16 mx-auto mb-4 rounded-full flex items-center justify-center bg-red-50">
              <XCircle className="w-6 h-6 text-red-400" />
            </div>
            <h2 className="text-lg font-bold text-foreground mb-2">Invalid Link</h2>
            <p className="text-sm text-muted-foreground mb-6">This invite link is invalid or has expired.</p>
            <button
              onClick={() => navigate('/')}
              className="px-6 py-2.5 text-sm font-semibold rounded-xl bg-border text-soft hover:bg-border transition-all cursor-pointer"
            >
              Go Home
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
