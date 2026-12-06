import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Check, LogIn, FileText, Link, MoreVertical, GraduationCap } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu'
import api from '@/lib/api'
import { toast } from 'sonner'
import { useSidebar } from '@/components/ui/sidebar'
import ProfilePictureAvatar from '@/components/ProfilePictureAvatar'
import useAuthStore from '@/stores/authStore'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { EmptyState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import LoadError from '@/components/LoadError'
import PageLoader from '@/components/PageLoader'
import useClassroomStore from '@/stores/classroomStore'

const Dashboard = () => {
  const user = useAuthStore((s) => s.user)
  const fetchUser = useAuthStore((s) => s.fetchUser)
  const { classrooms, error: classroomsError, fetchClassrooms } = useClassroomStore()
  const [pageLoading, setPageLoading] = useState(true)
  const [copiedId, setCopiedId] = useState(null)
  const [inviteCode, setInviteCode] = useState('')
  const [joining, setJoining] = useState(false)
  const [resources, setResources] = useState([])
  const [resourcesLoading, setResourcesLoading] = useState(false)
  const navigate = useNavigate()
  const { setOpenMobile } = useSidebar()

  const getGreeting = () => {
    const hour = new Date().getHours()
    if (hour < 12) return 'Good morning'
    if (hour < 18) return 'Good afternoon'
    return 'Good evening'
  }

  useEffect(() => {
    const init = async () => {
      await Promise.all([fetchUser(), fetchClassrooms()])
      setPageLoading(false)
    }
    init()
  }, [])

  useEffect(() => {
    if (user?.role === 'teacher') {
      fetchTeacherResources()
    }
  }, [user])

  const fetchTeacherResources = async () => {
    setResourcesLoading(true)
    try {
      const res = await api.get('/teacher/resources')
      setResources(res.data.resources || [])
    } catch {
      // silently fail
    } finally {
      setResourcesLoading(false)
    }
  }

  const handleJoinClassroom = async (e) => {
    e.preventDefault()
    if (!inviteCode.trim()) return
    setJoining(true)
    try {
      const res = await api.post('/classrooms/join', { invite_code: inviteCode.trim() })
      toast.success(res.data.message || 'Join request sent!')
      setInviteCode('')
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to join classroom')
    } finally {
      setJoining(false)
    }
  }

  const handleCopyLink = (e, id, code) => {
    e.stopPropagation()
    const link = `${window.location.origin}/join/${code}`
    navigator.clipboard.writeText(link)
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 2000)
  }

  const handleSelect = (cls) => {
    navigate(`/classroom/${cls.id}`)
    setOpenMobile(false)
  }

  if (pageLoading) {
    return (
      <PageLoader label="Loading your classrooms" />
    )
  }

  if (classroomsError && classrooms.length === 0) {
    return (
      <LoadError
        error={classroomsError}
        onRetry={async () => {
          setPageLoading(true)
          await fetchClassrooms(true)
          setPageLoading(false)
        }}
      />
    )
  }

  return (
    <div className="p-6">
      <div className="max-w-7xl mx-auto space-y-10">
        <PageHeader
          title={`${getGreeting()}, ${user?.username || 'there'}`}
          description={user?.role === 'teacher' ? 'Your classrooms and uploaded documents.' : 'Your classrooms. Pick one to see notes, quizzes and announcements.'}
          actions={user?.role === 'teacher' && (
            <Button onClick={() => navigate('/classroom/new')}><Plus /> New classroom</Button>
          )}
        />

        {/* Join Classroom — Student */}
        {user?.role === 'student' && (
          <form onSubmit={handleJoinClassroom} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4">
            <LogIn className="size-4 shrink-0 text-muted-foreground" />
            <Input
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
              placeholder="Enter invite code"
              aria-label="Invite code"
              className="min-w-40 flex-1 uppercase tracking-wider"
              maxLength={10}
            />
            <Button type="submit" disabled={joining || !inviteCode.trim()}>
              {joining ? 'Joining…' : 'Join classroom'}
            </Button>
          </form>
        )}

        {/* Classrooms Grid */}
        {classrooms.length === 0 && (
          <EmptyState
            icon={GraduationCap}
            title={user?.role === 'teacher' ? 'Create your first classroom' : 'No classrooms yet'}
            description={user?.role === 'teacher' ? 'Add notes and past papers, and your students get an AI tutor that cites them.' : 'Enter an invite code from your teacher to join a classroom.'}
            action={user?.role === 'teacher' && <Button onClick={() => navigate('/classroom/new')}><Plus /> New classroom</Button>}
          />
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {classrooms.map((cls) => {
            const colors = ['#4a7c59', '#7c4a4a', '#4a5f7c', '#7c6a4a', '#4a6b7c', '#6a4a7c']
            const fallbackColor = colors[[...String(cls.id)].reduce((h, ch) => h + ch.charCodeAt(0), 0) % colors.length]

            return (
              <div
                key={cls.id}
                onClick={() => handleSelect(cls)}
                className="group relative overflow-hidden rounded-xl border border-border bg-card shadow-card cursor-pointer transition-all duration-200 hover:shadow-float hover:border-line-strong"
              >
                {/* Banner */}
                <div className="h-28 sm:h-32 relative overflow-hidden bg-border">
                  {cls.banner ? (
                    <img
                      src={cls.banner}
                      alt=""
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        e.target.style.display = 'none'
                        if (cls.banner_color) {
                          e.target.parentElement.style.background = cls.banner_color.startsWith('linear-gradient') ? cls.banner_color : `linear-gradient(135deg, ${cls.banner_color}, ${cls.banner_color}dd)`
                        } else {
                          e.target.parentElement.style.background = `linear-gradient(135deg, ${fallbackColor}, ${fallbackColor}dd)`
                        }
                      }}
                    />
                  ) : cls.banner_color ? (
                    <div
                      className="w-full h-full"
                      style={{ background: cls.banner_color.startsWith('linear-gradient') ? cls.banner_color : `linear-gradient(135deg, ${cls.banner_color}, ${cls.banner_color}dd)` }}
                    />
                  ) : (
                    <div
                      className="w-full h-full"
                      style={{ background: `linear-gradient(135deg, ${fallbackColor}, ${fallbackColor}dd)` }}
                    />
                  )}
                  {/* Ref code on banner */}
                  
                </div>

                {/* Content */}
                <div className="p-4">
                  <h3 className="font-serif text-lg font-semibold leading-tight text-foreground">
                    {cls.name}
                  </h3>
                  <div className="flex items-center gap-2 mt-2">
                    <ProfilePictureAvatar 
                      profilePictureUrl={cls.teacher_profile_picture}
                      username={cls.teacher_name}
                      size="sm"
                    />
                    <p className="text-xs text-muted-foreground">
                      {cls.teacher_name || 'Teacher'}
                    </p>
                  </div>
                </div>

                {/* Teacher badge */}
                {user?.id === cls.teacher_id && (
                  <div className="absolute top-3 left-3 z-10 flex items-center gap-1 rounded-full bg-black/55 px-2.5 py-0.5 text-2xs font-semibold text-white backdrop-blur-sm">
                    <GraduationCap className="w-3 h-3" />
                    Teacher
                  </div>
                )}

                {/* Bottom bar */}
                <div className="px-4 pb-3 flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">
                    {cls.student_count || 0} students
                  </span>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label="Classroom actions" onClick={(e) => e.stopPropagation()}>
                        <MoreVertical />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-[140px]">
                      <DropdownMenuItem
                        onClick={(e) => handleCopyLink(e, cls.id, cls.invite_code)}
                        className="text-xs gap-2 cursor-pointer"
                      >
                        {copiedId === cls.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Link className="w-3.5 h-3.5" />
                        )}
                        {copiedId === cls.id ? 'Copied!' : 'Copy Link'}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            )
          })}
        </div>

        {/* Uploaded Documents - Teacher Only */}
        {user?.role === 'teacher' && (
          <section>
            <div className="mb-4 flex items-center gap-2">
              <h2 className="font-serif text-2xl font-semibold text-foreground">Uploaded documents</h2>
              {!resourcesLoading && <Badge variant="secondary">{resources.length}</Badge>}
            </div>

            {resourcesLoading ? (
              <PageLoader compact label="Loading documents" />
            ) : resources.length === 0 ? (
              <EmptyState
                className="rounded-xl border border-dashed border-border py-10"
                icon={FileText}
                title="No documents yet"
                description="Upload PDFs inside a classroom and they will show up here."
              />
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {resources.map((doc) => (
                  <div key={doc.id} className="flex items-start gap-3 rounded-xl border border-border bg-card p-3 transition-colors hover:border-line-strong">
                    <div className="rounded-lg bg-primary/10 p-2 text-brand"><FileText className="size-4" /></div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">{doc.filename}</p>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {doc.classroom_name}
                        {doc.file_size ? ` · ${(doc.file_size / 1024).toFixed(0)} KB` : ''}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {doc.resource_type && (
                          <Badge variant={doc.resource_type === 'pyq' ? 'warning' : doc.resource_type === 'notes' ? 'default' : 'outline'}>
                            {doc.resource_type === 'pyq' ? 'PYQ' : doc.resource_type === 'notes' ? 'Notes' : 'Other'}
                          </Badge>
                        )}
                        <Badge variant={doc.indexed ? 'success' : 'warning'}>{doc.indexed ? 'Indexed' : 'Pending'}</Badge>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>

    </div>
  )
}

export default Dashboard
