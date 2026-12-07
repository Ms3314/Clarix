import { useState, useEffect } from 'react'
import PageLoader from '@/components/PageLoader'
import { useParams, useNavigate } from 'react-router-dom'
import { CheckCircle, Clock, LogIn, XCircle, Users, Globe, Lock, BookOpen, HelpCircle, Megaphone, Loader2 } from 'lucide-react'
import api from '@/lib/api'
import { refreshClassroomList } from '@/lib/queries'
import { toast } from 'sonner'
import ThemeToggle from '@/components/ThemeToggle'
import ProfilePictureAvatar from '@/components/ProfilePictureAvatar'
import { plural } from '@/lib/format'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'

const FEATURE_ICONS = {
  resources_enabled: { icon: BookOpen, label: 'Resources' },
  quizzes_enabled: { icon: HelpCircle, label: 'Quizzes' },
  announcements_enabled: { icon: Megaphone, label: 'Announcements' },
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
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <ThemeToggle floating />
        <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-float">
          <EmptyState
            icon={joinState === 'success' ? CheckCircle : Clock}
            title={joinState === 'success' ? 'Welcome!' : 'Request sent'}
            description={joinMessage}
            action={<Button className="mt-2" onClick={() => navigate('/dashboard')}>Go to Dashboard</Button>}
          />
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
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <ThemeToggle floating />
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-card shadow-float">
        <div className="flex items-center gap-2.5 border-b border-border px-6 py-4 sm:px-8">
          <img src="/icon.png" alt="" className="size-7 object-contain" />
          <span className="text-sm font-semibold tracking-tight text-foreground">Clarix</span>
        </div>

        {classInfo && (
          <div className="relative h-40 overflow-hidden bg-muted sm:h-48">
            {classInfo.banner ? (
              <img
                src={classInfo.banner}
                alt=""
                className="h-full w-full object-cover"
                onError={(e) => {
                  e.target.style.display = 'none'
                }}
              />
            ) : (
              <div className="h-full w-full bg-primary/20" />
            )}
          </div>
        )}

        {classInfo ? (
          <div className="space-y-5 p-6 sm:p-8">
            <div>
              <h1 className="mb-3 text-3xl font-semibold tracking-tight text-foreground">{classInfo.name}</h1>
              <div className="flex items-center gap-3">
                <ProfilePictureAvatar profilePictureUrl={classInfo.teacher_profile_picture} username={classInfo.teacher_name || 'Teacher'} size="sm" />
                <div>
                  <p className="text-sm font-medium text-foreground">{classInfo.teacher_name || 'Teacher'}</p>
                  <p className="text-xs text-muted-foreground">Teacher</p>
                </div>
              </div>

              {classInfo.co_teachers?.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  <span className="text-xs text-muted-foreground">Co-teachers:</span>
                  {classInfo.co_teachers.map((ct) => (
                    <Badge key={ct.id} variant="secondary">{ct.username}</Badge>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">
                {classInfo.is_public ? <Globe className="size-3" /> : <Lock className="size-3" />}
                {classInfo.is_public ? 'Public' : 'Private'}
              </Badge>
              {classInfo.subject && <Badge variant="secondary">{classInfo.subject}</Badge>}
              <Badge variant="outline">
                <Users className="size-3" />
                {plural(classInfo.student_count || 0, 'student')}
              </Badge>
            </div>

            {classInfo.description && <p className="text-sm leading-relaxed text-soft">{classInfo.description}</p>}

            {enabledFeatures.length > 0 && (
              <div>
                <p className="mb-2 text-2xs font-semibold uppercase tracking-widest text-muted-foreground">In this classroom</p>
                <div className="flex flex-wrap gap-2">
                  {enabledFeatures.map(({ icon: Icon, label }) => (
                    <Badge key={label}>
                      <Icon className="size-3" />
                      {label}
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            {joinState === 'joining' ? (
              <Button size="lg" className="w-full" disabled>
                <Loader2 className="animate-spin" />
                Joining…
              </Button>
            ) : showJoinButton ? (
              <Button size="lg" className="w-full" onClick={handleJoin}>Join classroom</Button>
            ) : showLoginButton ? (
              <Button size="lg" className="w-full" onClick={handleLogin}>
                <LogIn />
                Sign in to join
              </Button>
            ) : null}
          </div>
        ) : (
          <EmptyState
            icon={XCircle}
            title="Invalid link"
            description="This invite link is invalid or has expired."
            action={<Button variant="outline" className="mt-2" onClick={() => navigate('/')}>Go home</Button>}
          />
        )}
      </div>
    </div>
  )
}
