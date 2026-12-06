import { useState, useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Input, Textarea, Label } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Tabs } from '@/components/ui/tabs'
import { EmptyState } from '@/components/ui/empty-state'
import LoadError from '@/components/LoadError'
import ProfilePictureAvatar from '@/components/ProfilePictureAvatar'
import PageLoader from '@/components/PageLoader'
import { useParams, useNavigate } from 'react-router-dom'
import {
  ArrowLeft, Edit3, Folder, HelpCircle, Users, Sparkles, Megaphone, CheckSquare,
  Trash2, FileText, Link, X, MoreVertical,
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu'
import ResourceBrowser from '@/components/classroom/ResourceBrowser'
import PdfViewerPanel from '@/components/classroom/PdfViewerPanel'
import ClassroomSettings from '@/components/classroom/ClassroomSettings'
import QuizTab from '@/components/classroom/QuizTab'
import api from '@/lib/api'
import { toast } from 'sonner'
import useAuthStore from '@/stores/authStore'
import useClassroomDetailStore from '@/stores/classroomDetailStore'
import useUploadStore from '@/stores/uploadStore'

const ClassroomDetail = () => {
  const { id } = useParams()
  const navigate = useNavigate()
  const numericId = id

  const user = useAuthStore((s) => s.user)
  const fetchUser = useAuthStore((s) => s.fetchUser)
  const {
    getEntityData, getEntityError, fetchAll, fetchPending: fetchPendingStore,
    invalidateEntity, setEntityData,
    fetchStudents: fetchStudentsStore, fetchResources: fetchResourcesStore,
    fetchAnnouncements: fetchAnnouncementsStore,
    fetchFolders: fetchFoldersStore,
  } = useClassroomDetailStore()

  const classroom = getEntityData(numericId, 'classroom')
  const students = getEntityData(numericId, 'students') || []
  const resources = getEntityData(numericId, 'resources') || []
  const quizzes = getEntityData(numericId, 'quizzes') || []
  const announcements = getEntityData(numericId, 'announcements') || []
  const folders = getEntityData(numericId, 'folders') || []
  const pendingStudents = getEntityData(numericId, 'pending') || []

  const [pageLoading, setPageLoading] = useState(true)
  const [activeTab, setActiveTab] = useState('Overview')
  const [isEditing, setIsEditing] = useState(false)
  const [editName, setEditName] = useState('')
  const [announcementMsg, setAnnouncementMsg] = useState('')
  const [announcementPosting, setAnnouncementPosting] = useState(false)
  const [studentName, setStudentName] = useState('')
  const [studentEmail, setStudentEmail] = useState('')
  const [inviteLoading, setInviteLoading] = useState(false)
  const [showUploadDialog, setShowUploadDialog] = useState(false)
  const [dialogFiles, setDialogFiles] = useState([])
  const [dialogFileTypes, setDialogFileTypes] = useState([])
  const [actionLoading, setActionLoading] = useState(null)
  const [generatingAI, setGeneratingAI] = useState(false)
  const [aiMaterial, setAiMaterial] = useState(null)
  const [showAIModal, setShowAIModal] = useState(false)
  const [selectedFolderId, setSelectedFolderId] = useState(null)
  const [viewingResource, setViewingResource] = useState(null)
  const uploadActive = useUploadStore((s) => s.queue.some((q) => q.status === 'pending' || q.status === 'uploading'))

  useEffect(() => {
    const fetchAllData = async () => {
      setPageLoading(true)
      try {
        await Promise.all([fetchUser(), fetchAll(numericId)])
      } catch (error) {
        toast.error('Failed to load classroom')
        if (error.response?.status === 401) navigate('/')
      } finally {
        setPageLoading(false)
      }
    }
    fetchAllData()
  }, [numericId])

  useEffect(() => {
    if (activeTab === 'Students' && user?.role === 'teacher') {
      fetchPendingStore(numericId, true)
    }
  }, [activeTab, numericId, user?.role])

  const saveEditedName = async (e) => {
    e.preventDefault()
    if (!editName.trim()) return
    try {
      await api.put(`/classrooms/${numericId}`, { name: editName })
      setEntityData(numericId, 'classroom', { ...classroom, name: editName })
      setIsEditing(false)
      toast.success('Name updated')
    } catch (err) {
      toast.error('Failed to update name')
    }
  }

  const handlePostAnnouncement = async (e) => {
    e.preventDefault()
    if (!announcementMsg.trim()) return
    setAnnouncementPosting(true)
    try {
      await api.post(`/classrooms/${numericId}/announcements`, {
        title: announcementMsg.slice(0, 50),
        content: announcementMsg,
      })
      toast.success('Announcement posted!')
      setAnnouncementMsg('')
      invalidateEntity(numericId, 'announcements')
      fetchAnnouncementsStore(numericId, true)
    } catch (err) {
      toast.error('Failed to post announcement')
    } finally {
      setAnnouncementPosting(false)
    }
  }

  const handleDeleteAnnouncement = async (annId) => {
    try {
      await api.delete(`/classrooms/${numericId}/announcements/${annId}`)
      toast.success('Announcement deleted')
      invalidateEntity(numericId, 'announcements')
      fetchAnnouncementsStore(numericId, true)
    } catch {
      toast.error('Failed to delete')
    }
  }

  const handleInviteStudent = async (e) => {
    e.preventDefault()
    if (!studentEmail.trim()) return
    setInviteLoading(true)
    try {
      await api.post(`/classrooms/${numericId}/invite`, { email: studentEmail.trim() })
      toast.success('Student invited!')
      setStudentEmail('')
      setStudentName('')
      invalidateEntity(numericId, 'students')
      fetchStudentsStore(numericId, true)
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to invite')
    } finally {
      setInviteLoading(false)
    }
  }

  const handleApproveStudent = async (studentId) => {
    setActionLoading(studentId)
    try {
      await api.post(`/classrooms/${numericId}/pending/${studentId}/approve`)
      toast.success('Student approved!')
      invalidateEntity(numericId, 'pending')
      invalidateEntity(numericId, 'students')
      fetchPendingStore(numericId, true)
      fetchStudentsStore(numericId, true)
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to approve')
    } finally {
      setActionLoading(null)
    }
  }

  const handleRejectStudent = async (studentId) => {
    setActionLoading(studentId)
    try {
      await api.delete(`/classrooms/${numericId}/pending/${studentId}/reject`)
      toast.success('Request rejected')
      invalidateEntity(numericId, 'pending')
      fetchPendingStore(numericId, true)
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to reject')
    } finally {
      setActionLoading(null)
    }
  }

  const handleFileSelected = (e) => {
    const files = Array.from(e.target.files || [])
    if (files.length === 0) return

    const valid = []
    for (const f of files) {
      if (!f.name.toLowerCase().endsWith('.pdf')) {
        toast.error(`"${f.name}" is not a PDF`)
        continue
      }
      if (f.size > 10 * 1024 * 1024) {
        toast.error(`"${f.name}" exceeds 10MB limit`)
        continue
      }
      valid.push(f)
    }

    if (valid.length === 0) return

    setDialogFiles(valid)
    setDialogFileTypes(valid.map(() => 'notes'))
    setShowUploadDialog(true)
    e.target.value = ''
  }

  const handleConfirmUpload = () => {
    if (dialogFiles.length === 0) return
    useUploadStore.getState().addFiles(dialogFiles, dialogFileTypes, numericId, selectedFolderId)
    setShowUploadDialog(false)
    setDialogFiles([])
    setDialogFileTypes([])
  }

  const handleCreateFolder = async (name, parentId) => {
    if (!name.trim()) return
    try {
      await api.post(`/classrooms/${numericId}/folders`, { name: name.trim(), parent_id: parentId || null })
      invalidateEntity(numericId, 'folders')
      fetchFoldersStore(numericId, true)
      toast.success('Folder created')
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to create folder')
    }
  }

  const handleDeleteFolder = async (folderId) => {
    try {
      await api.delete(`/classrooms/${numericId}/folders/${folderId}`)
      invalidateEntity(numericId, 'folders')
      fetchFoldersStore(numericId, true)
      if (selectedFolderId === folderId) setSelectedFolderId(null)
      toast.success('Folder deleted')
    } catch { toast.error('Failed to delete folder') }
  }

  const handleMoveResource = async (resourceId, folderId) => {
    try {
      await api.put(`/classrooms/${numericId}/resources/${resourceId}/move`, { folder_id: folderId })
      invalidateEntity(numericId, 'resources')
      fetchResourcesStore(numericId, true)
      toast.success('Resource moved')
    } catch { toast.error('Failed to move resource') }
  }

  const handleDeleteResource = async (resourceId) => {
    try {
      await api.delete(`/classrooms/${numericId}/resources/${resourceId}`)
      toast.success('Resource deleted')
      invalidateEntity(numericId, 'resources')
      fetchResourcesStore(numericId, true)
    } catch {
      toast.error('Failed to delete')
    }
  }

  const handleGenerateReview = async () => {
    setGeneratingAI(true)
    setAiMaterial(null)
    try {
      const res = await api.post(`/classrooms/${numericId}/chat`, {
        query: `Generate a comprehensive review sheet for "${classroom?.name}" covering all key topics. Include study tips and practice questions.`,
      })
      const content = res.data.response || 'No content generated.'
      setAiMaterial(content)
      setShowAIModal(true)
    } catch (err) {
      toast.error('Failed to generate review')
    } finally {
      setGeneratingAI(false)
    }
  }

  const saveAIToResources = async () => {
    if (!aiMaterial) return
    const blob = new Blob([aiMaterial], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Review-${classroom?.name}-${new Date().toISOString().split('T')[0]}.txt`
    a.click()
    toast.success('Review downloaded! Upload it as a PDF resource in the Resources tab.')
    setShowAIModal(false)
  }

  if (pageLoading || (!classroom && !getEntityError(numericId, 'classroom'))) {
    return (
      <PageLoader label="Loading classroom" />
    )
  }

  if (!classroom) {
    return (
      <LoadError
        error={getEntityError(numericId, 'classroom')}
        notFoundText="Classroom not found, or you don't have access to it."
        onRetry={async () => {
          setPageLoading(true)
          await fetchAll(numericId, true)
          setPageLoading(false)
        }}
      />
    )
  }

  const isTeacher = user?.role === 'teacher'

  const featureTabs = [
    { key: 'Announcements', flag: classroom?.announcements_enabled ?? true },
    { key: 'Resources', flag: classroom?.resources_enabled ?? true },
    { key: 'Quizzes', flag: classroom?.quizzes_enabled ?? true },
  ]

  const baseTabs = ['Overview', 'Students']
  const extraTabs = featureTabs.filter((t) => t.flag).map((t) => t.key)
  const settingsTab = isTeacher ? ['Settings'] : []
  const tabs = [...baseTabs, ...extraTabs, ...settingsTab]

  return (
    <div className="p-6">
      <div className="max-w-6xl mx-auto space-y-6 ">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <Button variant="outline" size="icon" onClick={() => navigate('/dashboard')} aria-label="Back to dashboard">
              <ArrowLeft />
            </Button>
            {isEditing ? (
              <form onSubmit={saveEditedName} className="flex items-center gap-2">
                <Input value={editName} onChange={(e) => setEditName(e.target.value)} className="font-serif text-lg" autoFocus aria-label="Classroom name" />
                <Button type="submit" size="sm">Save</Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setIsEditing(false)}>Cancel</Button>
              </form>
            ) : (
              <h1 className="truncate font-serif text-3xl font-semibold tracking-tight text-foreground">{classroom.name}</h1>
            )}
          </div>

          {isTeacher && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" aria-label="Classroom actions"><MoreVertical /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-[160px]">
                <DropdownMenuItem onClick={() => { setIsEditing(true); setEditName(classroom.name) }} className="gap-2 cursor-pointer">
                  <Edit3 className="size-4" /> Rename classroom
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    navigator.clipboard.writeText(`${window.location.origin}/join/${classroom.invite_code}`)
                    toast.success('Join link copied!')
                  }}
                  className="gap-2 cursor-pointer"
                >
                  <Link className="size-4" /> Copy join link
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        <Tabs value={activeTab} onChange={setActiveTab} tabs={tabs} />

        {/* Overview Tab */}
        {activeTab === 'Overview' && (
          <div className="space-y-8 animate-fade-in">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              {[
                ...(classroom?.resources_enabled ?? true ? [{ label: 'Resources', icon: Folder, count: resources.length, tab: 'Resources' }] : []),
                ...(classroom?.quizzes_enabled ?? true ? [{ label: 'Quizzes', icon: HelpCircle, count: quizzes.length, tab: 'Quizzes' }] : []),
                { label: 'Students', icon: Users, count: students.length, tab: 'Students' },
              ].map((item) => (
                <Card key={item.label} className="flex h-32 flex-col justify-between p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-muted-foreground">{item.label}</span>
                    <span className="rounded-lg bg-primary/10 p-1.5 text-brand"><item.icon className="size-4" /></span>
                  </div>
                  <div className="flex items-end justify-between">
                    <span className="font-serif text-4xl font-semibold text-foreground">{item.count}</span>
                    <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setActiveTab(item.tab)}>View →</Button>
                  </div>
                </Card>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 pt-4">
              {/* Activity Timeline */}
              <div className="lg:col-span-2 border rounded-2xl p-6 bg-surface/40 border-border">
                <h2 className="mb-6 flex items-center gap-2 font-serif text-xl font-semibold text-foreground">
                  Recent activity
                </h2>
                <div className="space-y-6 relative before:absolute before:inset-y-1 before:left-[19px] before:w-0.5 before:bg-border">
                  {resources.length === 0 && announcements.length === 0 && quizzes.length === 0 ? (
                    <p className="text-sm text-muted-foreground text-center py-8">No activity yet. Start by adding resources or posting announcements.</p>
                  ) : (
                    <>
                      {resources.slice(0, 2).map((res) => (
                        <div key={res.id} className="relative pl-10 flex items-start gap-4">
                          <span className="absolute left-0 p-1.5 rounded-full border bg-card border-border text-brand z-10">
                            <FileText className="w-3.5 h-3.5" />
                          </span>
                          <div className="p-4 rounded-xl border flex-1 space-y-1 bg-card border-border text-soft">
                            <div className="flex items-center justify-between">
                              <span className="text-xs  font-semibold text-brand">Resource Uploaded</span>
                              <span className="text-2xs  text-muted-foreground">{res.created_at ? new Date(res.created_at).toLocaleDateString() : 'Recently'}</span>
                            </div>
                            <p className="text-sm font-sans font-medium line-clamp-1 text-foreground">{res.filename} was added to the classroom.</p>
                          </div>
                        </div>
                      ))}
                      {announcements.slice(0, 1).map((ann) => (
                        <div key={ann.id} className="relative pl-10 flex items-start gap-4">
                          <span className="absolute left-0 p-1.5 rounded-full border bg-card border-border text-brand z-10">
                            <Megaphone className="w-3.5 h-3.5" />
                          </span>
                          <div className="p-4 rounded-xl border flex-1 space-y-1 bg-card border-border text-soft">
                            <div className="flex items-center justify-between">
                              <span className="text-xs  font-semibold text-brand">Announcement</span>
                              <span className="text-2xs  text-muted-foreground">{ann.created_at ? new Date(ann.created_at).toLocaleDateString() : ''}</span>
                            </div>
                            <p className="text-sm font-sans line-clamp-2 text-foreground">{ann.content}</p>
                          </div>
                        </div>
                      ))}
                      {quizzes.slice(0, 1).map((quiz) => (
                        <div key={quiz.id} className="relative pl-10 flex items-start gap-4">
                          <span className="absolute left-0 p-1.5 rounded-full border bg-card border-border text-brand z-10">
                            <CheckSquare className="w-3.5 h-3.5" />
                          </span>
                          <div className="p-4 rounded-xl border flex-1 space-y-1 bg-card border-border text-soft">
                            <div className="flex items-center justify-between">
                              <span className="text-xs  font-semibold text-brand">Quiz Published</span>
                              <span className="text-2xs  text-muted-foreground">{quiz.created_at ? new Date(quiz.created_at).toLocaleDateString() : ''}</span>
                            </div>
                            <p className="text-sm font-sans line-clamp-1 text-foreground">"{quiz.title}" is now active with {quiz.question_count || 0} questions.</p>
                          </div>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              </div>

              {/* Faculty: visible to students and teachers */}
              {(classroom.faculty?.length ?? 0) > 0 && (
                <div className="border rounded-2xl p-6 bg-surface/40 border-border h-fit">
                  <h2 className="mb-4 font-serif text-xl font-semibold text-foreground">Faculty</h2>
                  <ul className="space-y-3">
                    {classroom.faculty.map((t) => (
                      <li key={t.id} className="flex items-center gap-3">
                        <ProfilePictureAvatar profilePictureUrl={t.profile_picture_url} username={t.username} size="sm" />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground truncate">{t.username}</p>
                          <p className="text-2xs uppercase tracking-widest text-muted-foreground">
                            {t.is_owner ? 'Teacher' : 'Co-teacher'}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Right Widgets */}
              {/* <div className="space-y-6">
                {/* AI Insights */}
                {/* <div className="rounded-2xl border p-6 flex flex-col justify-between transition-colors duration-300 bg-gradient-to-b from-card to-muted border-border text-foreground">
                  <div className="space-y-4">
                    <div className="flex items-center gap-2">
                      <span className="p-1.5 rounded-lg bg-green-150 text-brand">
                        <Sparkles className="w-4 h-4 animate-pulse" />
                      </span>
                      <h4 className="font-bold text-sm tracking-tight font-sans">AI Insights</h4>
                    </div>
                    <p className="text-xs leading-relaxed font-sans text-soft">
                      Based on available resources, you can generate a comprehensive review sheet for your students covering all key topics in <strong>"{classroom.name}"</strong>.
                    </p>
                  </div>
                  <div className="pt-5 border-t border-dashed mt-4 border-border">
                    <button
                      onClick={handleGenerateReview}
                      disabled={generatingAI}
                      className="w-full flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-semibold rounded-xl cursor-pointer transition-all active:scale-95 text-white bg-primary hover:bg-[#35583f] disabled:bg-border"
                    >
                      {generatingAI ? (
                        <>
                          <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          Generating...
                        </>
                      ) : (
                        'Generate Review Material →'
                      )}
                    </button>
                  </div>
                </div> */}

                {/* Upcoming */}
                {/* <div className="rounded-2xl border p-6 space-y-4 bg-card border-border">
                  <h4 className="font-bold text-sm tracking-tight font-sans text-foreground">Upcoming</h4>
                  <p className="text-xs text-muted-foreground">No upcoming events scheduled.</p>
                </div> */}
              {/* </div> */}
            </div>
          </div>
        )}

        {/* Announcements Tab */}
        {activeTab === 'Announcements' && (
          <div className="space-y-6 animate-fade-in max-w-4xl">
            {isTeacher && (
              <form
                onSubmit={handlePostAnnouncement}
                className="space-y-4 rounded-xl border border-border bg-card p-5"
              >
                <h2 className="font-serif text-xl font-semibold text-foreground">Post an announcement</h2>
                <Textarea
                  className="h-24"
                  placeholder="What would you like to share with your students today?"
                  aria-label="Announcement"
                  value={announcementMsg}
                  onChange={(e) => setAnnouncementMsg(e.target.value)}
                />
                <div className="flex justify-end">
                  <Button type="submit" disabled={announcementPosting || !announcementMsg.trim()}>
                    {announcementPosting ? 'Posting…' : 'Publish'}
                  </Button>
                </div>
              </form>
            )}

            <div className="space-y-4">
              {announcements.length === 0 ? (
                <EmptyState icon={Megaphone} title="No announcements yet" description={isTeacher ? 'Post one above to keep your students in the loop.' : 'Your teacher has not posted anything yet.'} />
              ) : (
                announcements.map((ann) => (
                  <Card key={ann.id} className="p-5">
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-3">
                        <div className="flex size-8 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-brand">
                          {(ann.teacher_name || 'T').charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <div className="flex items-center gap-1.5">
                            <h3 className="text-sm font-medium text-foreground">{ann.teacher_name || 'Teacher'}</h3>
                            <Badge variant="secondary">Instructor</Badge>
                          </div>
                          <span className="text-2xs  text-muted-foreground leading-none mt-0.5 block">
                            {ann.created_at ? new Date(ann.created_at).toLocaleDateString() : ''}
                          </span>
                        </div>
                      </div>
                      {isTeacher && (
                        <Button variant="ghost" size="icon-sm" aria-label="Delete announcement" className="hover:text-destructive" onClick={() => handleDeleteAnnouncement(ann.id)}>
                          <Trash2 />
                        </Button>
                      )}
                    </div>
                    <p className="text-sm leading-relaxed whitespace-pre-wrap">{ann.content}</p>
                  </Card>
                ))
              )}
            </div>
          </div>
        )}

        {/* Students Tab */}
        {activeTab === 'Students' && (
          <div className="space-y-6 animate-fade-in max-w-4xl">
            {isTeacher && (
              <form
                onSubmit={handleInviteStudent}
                className="grid grid-cols-1 items-end gap-4 rounded-xl border border-border bg-card p-5 sm:grid-cols-3"
              >
                <div>
                  <Label htmlFor="student-name">Student name</Label>
                  <Input id="student-name" placeholder="e.g. Alishba Khan" value={studentName} onChange={(e) => setStudentName(e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="student-email">Student email</Label>
                  <Input id="student-email" type="email" placeholder="e.g. khan@student.com" value={studentEmail} onChange={(e) => setStudentEmail(e.target.value)} required />
                </div>
                <Button type="submit" disabled={inviteLoading || !studentEmail.trim()}>
                  {inviteLoading ? 'Inviting…' : 'Add student'}
                </Button>
              </form>
            )}

            {/* Pending Requests */}
            {isTeacher && pendingStudents.length > 0 && (
              <div className="border rounded-xl overflow-hidden border-border">
                <div className="px-4 py-3 bg-surface border-b border-border">
                  <span className="text-2xs  font-bold tracking-wider text-muted-foreground uppercase">
                    Pending Requests ({pendingStudents.length})
                  </span>
                </div>
                <div className="divide-y divide-border">
                  {pendingStudents.map((student) => (
                    <div key={student.id} className="px-4 py-3 flex items-center justify-between bg-card">
                      <div className="flex items-center gap-3">
                        <div className="w-7 h-7 rounded-full bg-muted text-muted-foreground flex items-center justify-center font-extrabold text-2xs">
                          {(student.username || student.email || '?').charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-soft">{student.username || student.email}</p>
                          <p className="text-2xs  text-muted-foreground">{student.email}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button size="sm" onClick={() => handleApproveStudent(student.id)} disabled={actionLoading === student.id}>Approve</Button>
                        <Button size="sm" variant="outline" onClick={() => handleRejectStudent(student.id)} disabled={actionLoading === student.id}>Reject</Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="border rounded-xl overflow-hidden border-border">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="text-2xs  text-muted-foreground uppercase border-b bg-surface border-border">
                    <th className="py-3 px-4">Student</th>
                    <th className="py-3 px-4">Email</th>
                    <th className="py-3 px-4">Joined</th>
                  </tr>
                </thead>
                <tbody className="text-xs divide-y divide-border">
                  {students.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="py-6 text-center text-muted-foreground ">No students enrolled yet.</td>
                    </tr>
                  ) : (
                    students.map((student) => (
                      <tr key={student.id} className="text-soft">
                        <td className="py-3 px-4 flex items-center gap-2.5">
                          <div className="w-7 h-7 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center font-extrabold text-2xs leading-none">
                            {(student.username || student.email || 'S').charAt(0).toUpperCase()}
                          </div>
                          <span className="font-semibold">{student.username || student.email}</span>
                        </td>
                        <td className="py-3 px-4  text-muted-foreground">{student.email || '—'}</td>
                        <td className="py-3 px-4 text-muted-foreground">{student.enrolled_at ? new Date(student.enrolled_at).toLocaleDateString() : '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Resources Tab */}
        {activeTab === 'Resources' && (
          <div className="animate-fade-in">
            <ResourceBrowser
              folders={folders}
              resources={resources}
              isTeacher={isTeacher}
              selectedFolderId={selectedFolderId}
              onSelectFolder={setSelectedFolderId}
              onOpenFile={setViewingResource}
              onDeleteResource={handleDeleteResource}
              onDeleteFolder={handleDeleteFolder}
              onCreateFolder={handleCreateFolder}
              onMoveResource={handleMoveResource}
              onUploadFiles={handleFileSelected}
              uploadActive={uploadActive}
            />

            {viewingResource && (
              <PdfViewerPanel
                resource={viewingResource}
                user={user}
                classroomId={numericId}
                onClose={() => setViewingResource(null)}
              />
            )}
          </div>
        )}

        {/* Quizzes Tab */}
        {activeTab === 'Quizzes' && (
          <QuizTab classroomId={numericId} isTeacher={isTeacher} />
        )}

        {/* Settings Tab */}
        {activeTab === 'Settings' && isTeacher && (
          <ClassroomSettings
            classroom={classroom}
            numericId={numericId}
            onSaved={(data) => {
              setEntityData(numericId, 'classroom', data)
            }}
          />
        )}
      </div>

      {/* AI Modal */}
      {/* Upload confirmation dialog */}
      {showUploadDialog && dialogFiles.length > 0 && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setShowUploadDialog(false)}>
          <div className="bg-card rounded-xl w-full max-w-lg shadow-xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-4 border-b border-border flex items-center justify-between">
              <h3 className="text-sm font-bold text-soft">Confirm Upload</h3>
              <span className="text-2xs font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                {dialogFiles.length} file{dialogFiles.length > 1 ? 's' : ''}
              </span>
            </div>
            <div className="px-5 py-4 space-y-3 max-h-96 overflow-y-auto">
              <p className="text-xs text-muted-foreground font-medium">Set type for each file:</p>
              {dialogFiles.map((f, i) => {
                const type = dialogFileTypes[i] || 'notes'
                const setType = (t) => {
                  const next = [...dialogFileTypes]
                  next[i] = t
                  setDialogFileTypes(next)
                }
                const chip = (t, label, activeColor, color) => (
                  <button
                    type="button"
                    onClick={() => setType(t)}
                    className={`px-2 py-0.5 rounded text-2xs font-semibold border cursor-pointer transition-all shrink-0 ${type === t ? activeColor : 'border-border text-muted-foreground hover:border-input'}`}
                  >
                    {label}
                  </button>
                )
                return (
                  <div key={i} className="flex items-center gap-2 p-2 rounded-lg bg-surface border border-border group">
                    <FileText className="w-4 h-4 text-muted-foreground shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-soft truncate">{f.name}</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {chip('notes', 'Notes', 'border-blue-400 bg-blue-100 text-blue-700', 'blue')}
                      {chip('pyq', 'PYQ', 'border-amber-400 bg-amber-100 text-amber-700', 'amber')}
                      {chip('other', 'Other', 'border-line-strong bg-border text-soft', 'zinc')}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const nextFiles = dialogFiles.filter((_, idx) => idx !== i)
                        const nextTypes = dialogFileTypes.filter((_, idx) => idx !== i)
                        setDialogFiles(nextFiles)
                        setDialogFileTypes(nextTypes)
                      }}
                      className="p-1 text-subtle hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )
              })}
            </div>
            <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-border bg-surface">
              <button
                onClick={() => { setShowUploadDialog(false); setDialogFiles([]); setDialogFileTypes([]) }}
                className="px-4 py-2 text-xs font-semibold text-soft border border-border rounded-lg hover:bg-muted cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmUpload}
                className="px-4 py-2 text-xs font-semibold text-white bg-primary rounded-lg hover:bg-[#35583f] cursor-pointer transition-colors"
              >
                Upload {dialogFiles.length} file{dialogFiles.length > 1 ? 's' : ''}
              </button>
            </div>
          </div>
        </div>
      )}

      {showAIModal && aiMaterial && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl border p-6 space-y-4 shadow-xl bg-card border-border text-foreground">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2 text-brand">
                <Sparkles className="w-5 h-5 animate-pulse" />
                <h3 className="font-bold text-base font-sans tracking-tight">Generated Review Material</h3>
              </div>
              <button onClick={() => setShowAIModal(false)} className="text-muted-foreground hover:text-foreground font-semibold cursor-pointer text-sm">
                Close
              </button>
            </div>
            <div className="max-h-[350px] overflow-y-auto p-4 rounded-xl border font-sans text-xs leading-relaxed space-y-3 border-border bg-surface/30 whitespace-pre-wrap">
              {aiMaterial}
            </div>
            <div className="flex flex-wrap gap-3 justify-end pt-3 border-t border-border">
              <button
                onClick={() => {
                  const blob = new Blob([aiMaterial], { type: 'text/plain' })
                  const url = URL.createObjectURL(blob)
                  const a = document.createElement('a')
                  a.href = url
                  a.download = `Review-${classroom.name}-${new Date().toISOString().split('T')[0]}.txt`
                  a.click()
                }}
                className="py-2 px-4 rounded-xl text-xs font-semibold border cursor-pointer transition-colors border-border text-muted-foreground hover:bg-surface bg-card"
              >
                Download (.txt)
              </button>
              <button
                onClick={saveAIToResources}
                className="py-2 px-4 rounded-xl text-xs font-semibold text-white cursor-pointer transition-all bg-primary hover:bg-[#35583f]"
              >
                Save to Resources
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default ClassroomDetail
