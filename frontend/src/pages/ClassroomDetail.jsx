import { useState, useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Input, Textarea, Label, Select } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, Td } from '@/components/ui/table'
import { formatDate, plural } from '@/lib/format'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Tabs } from '@/components/ui/tabs'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import LoadError from '@/components/LoadError'
import ProfilePictureAvatar from '@/components/ProfilePictureAvatar'
import PageLoader from '@/components/PageLoader'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft, Edit3, Folder, HelpCircle, Users, Sparkles, Megaphone,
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
import RecentActivity from '@/components/classroom/RecentActivity'
import api from '@/lib/api'
import { toast } from 'sonner'
import useAuthStore from '@/stores/authStore'
import { queryClient } from '@/lib/queryClient'
import {
  keys, useClassroom, useStudents, useResources, useQuizzes, useAnnouncements, useFolders, usePending,
  refreshAnnouncements, refreshClassroom, refreshFiles, refreshPeople,
} from '@/lib/queries'
import useUploadStore from '@/stores/uploadStore'

const ClassroomDetail = () => {
  const { id } = useParams()
  const navigate = useNavigate()
  const numericId = id

  const user = useAuthStore((s) => s.user)
  const fetchUser = useAuthStore((s) => s.fetchUser)
  const classroomQuery = useClassroom(numericId)
  const studentsQuery = useStudents(numericId)
  const resourcesQuery = useResources(numericId)
  const quizzesQuery = useQuizzes(numericId)
  const announcementsQuery = useAnnouncements(numericId)
  const foldersQuery = useFolders(numericId)
  const classroom = classroomQuery.data
  const students = studentsQuery.data || []
  const resources = resourcesQuery.data || []
  const quizzes = quizzesQuery.data || []
  const announcements = announcementsQuery.data || []
  const folders = foldersQuery.data || []
  const pageQueries = [classroomQuery, studentsQuery, resourcesQuery, quizzesQuery, announcementsQuery, foldersQuery]

  const [userLoading, setUserLoading] = useState(!user)
  const [searchParams, setSearchParams] = useSearchParams()
  const activeTab = searchParams.get('tab') || 'Overview'
  const setActiveTab = (tab) => setSearchParams(tab === 'Overview' ? {} : { tab }, { replace: true })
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
  const [resourceToDelete, setResourceToDelete] = useState(null)
  const [deletingResource, setDeletingResource] = useState(false)
  const [aiMaterial, setAiMaterial] = useState(null)
  const [showAIModal, setShowAIModal] = useState(false)
  const [selectedFolderId, setSelectedFolderId] = useState(null)
  const [viewingResource, setViewingResource] = useState(null)
  const uploadActive = useUploadStore((s) => s.queue.some((q) => q.status === 'pending' || q.status === 'uploading'))

  const { data: pendingStudents = [] } = usePending(numericId, activeTab === 'Students' && user?.role === 'teacher')

  useEffect(() => {
    fetchUser().finally(() => setUserLoading(false))
  }, [numericId])

  // The tabs share one page, so switching them mounts nothing; refetch whatever has gone stale here.
  useEffect(() => {
    // cancelRefetch: false joins a request already in flight instead of sending it again.
    queryClient.refetchQueries({ queryKey: keys.classroom(numericId), type: 'active', stale: true }, { cancelRefetch: false })
  }, [activeTab])

  const saveEditedName = async (e) => {
    e.preventDefault()
    if (!editName.trim()) return
    try {
      await api.put(`/classrooms/${numericId}`, { name: editName })
      queryClient.setQueryData(keys.classroom(numericId, 'detail'), { ...classroom, name: editName })
      refreshClassroom(numericId)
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
      refreshAnnouncements(numericId)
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
      refreshAnnouncements(numericId)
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
      refreshPeople(numericId)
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
      refreshPeople(numericId)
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
      refreshPeople(numericId)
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
      refreshFiles(numericId)
      toast.success('Folder created')
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to create folder')
    }
  }

  const handleDeleteFolder = async (folderId) => {
    try {
      await api.delete(`/classrooms/${numericId}/folders/${folderId}`)
      refreshFiles(numericId)
      if (selectedFolderId === folderId) setSelectedFolderId(null)
      toast.success('Folder deleted')
    } catch { toast.error('Failed to delete folder') }
  }

  const handleMoveResource = async (resourceId, folderId) => {
    try {
      await api.put(`/classrooms/${numericId}/resources/${resourceId}/move`, { folder_id: folderId })
      refreshFiles(numericId)
      toast.success('Resource moved')
    } catch { toast.error('Failed to move resource') }
  }

  // Asks first: deleting removes the file and everything the AI tutor learned from it.
  const handleDeleteResource = (resourceId) => {
    const resource = resources.find((r) => r.id === resourceId)
    setResourceToDelete({ id: resourceId, name: resource?.filename || 'this file' })
  }

  const confirmDeleteResource = async () => {
    if (!resourceToDelete) return
    setDeletingResource(true)
    try {
      await api.delete(`/classrooms/${numericId}/resources/${resourceToDelete.id}`)
      toast.success('Resource deleted')
      refreshFiles(numericId)
      setResourceToDelete(null)
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to delete')
    } finally {
      setDeletingResource(false)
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
      toast.error(err.response?.data?.detail || 'Failed to generate review')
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

  // A spinner only for what has never loaded. A request that failed before retries behind the page.
  const firstLoad = classroom
    ? pageQueries.some((q) => q.isLoading && !q.isFetched)
    : classroomQuery.isLoading
  if (userLoading || firstLoad) {
    return (
      <PageLoader label="Loading classroom" />
    )
  }

  if (!classroom) {
    return (
      <LoadError
        error={classroomQuery.error}
        notFoundText="Classroom not found, or you don't have access to it."
        onRetry={() => pageQueries.forEach((q) => q.refetch())}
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
                <Input value={editName} onChange={(e) => setEditName(e.target.value)} className="text-lg" autoFocus aria-label="Classroom name" />
                <Button type="submit" size="sm">Save</Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setIsEditing(false)}>Cancel</Button>
              </form>
            ) : (
              <h1 className="truncate text-3xl font-semibold tracking-tight text-foreground">{classroom.name}</h1>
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
                    <span className="text-4xl font-semibold text-foreground">{item.count}</span>
                    <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setActiveTab(item.tab)}>View →</Button>
                  </div>
                </Card>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 pt-4">
              <RecentActivity className="lg:col-span-2" resources={resources} announcements={announcements} quizzes={quizzes} />

              {/* Visible to students and teachers */}
              {(classroom.faculty?.length ?? 0) > 0 && (
                <Card className="h-fit p-5">
                  <h2 className="mb-4 text-xl font-semibold text-foreground">Teachers</h2>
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
                </Card>
              )}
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
                <h2 className="text-xl font-semibold text-foreground">Post an announcement</h2>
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
                            <Badge variant="secondary">Teacher</Badge>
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
              <Card className="p-5">
                <h2 className="mb-2 text-xl font-semibold text-foreground">Pending requests ({pendingStudents.length})</h2>
                <ul className="divide-y divide-border">
                  {pendingStudents.map((student) => (
                    <li key={student.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <ProfilePictureAvatar username={student.username || student.email} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">{student.username || student.email}</p>
                          <p className="truncate text-xs text-muted-foreground">{student.email}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button size="sm" onClick={() => handleApproveStudent(student.id)} disabled={actionLoading === student.id}>Approve</Button>
                        <Button size="sm" variant="outline" onClick={() => handleRejectStudent(student.id)} disabled={actionLoading === student.id}>Reject</Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            <Table columns={['Student', 'Email', 'Joined']}>
              {students.length === 0 ? (
                <tr>
                  <Td colSpan={3} className="py-6 text-center text-muted-foreground">No students enrolled yet.</Td>
                </tr>
              ) : (
                students.map((student) => (
                  <tr key={student.id}>
                    <Td>
                      <span className="flex items-center gap-2.5 font-medium text-foreground">
                        <ProfilePictureAvatar username={student.username || student.email} size="sm" />
                        {student.username || student.email}
                      </span>
                    </Td>
                    <Td className="text-muted-foreground">{student.email || '—'}</Td>
                    <Td className="text-muted-foreground">{student.enrolled_at ? formatDate(student.enrolled_at) : '—'}</Td>
                  </tr>
                ))
              )}
            </Table>
          </div>
        )}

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
              queryClient.setQueryData(keys.classroom(numericId, 'detail'), data)
              refreshClassroom(numericId)
            }}
          />
        )}
      </div>

      <ConfirmDialog
        open={!!resourceToDelete}
        onOpenChange={(open) => { if (!open) setResourceToDelete(null) }}
        title="Delete this file?"
        description={`"${resourceToDelete?.name || ''}" will be removed for everyone in the class, and the AI tutor will no longer use it. This cannot be undone.`}
        busy={deletingResource}
        onConfirm={confirmDeleteResource}
      />

      <Dialog open={showUploadDialog && dialogFiles.length > 0} onOpenChange={setShowUploadDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Upload {plural(dialogFiles.length, 'resource')}</DialogTitle>
            <DialogDescription>Choose a type for each one.</DialogDescription>
          </DialogHeader>
          <ul className="max-h-96 space-y-2 overflow-y-auto">
            {dialogFiles.map((f, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2">
                <FileText className="size-4 shrink-0 text-muted-foreground" />
                <p className="min-w-0 flex-1 truncate text-sm text-foreground">{f.name}</p>
                <Select
                  aria-label={`Type of ${f.name}`}
                  className="h-8 text-xs"
                  value={dialogFileTypes[i] || 'notes'}
                  onChange={(e) => {
                    const next = [...dialogFileTypes]
                    next[i] = e.target.value
                    setDialogFileTypes(next)
                  }}
                >
                  <option value="notes">Notes</option>
                  <option value="pyq">Past paper</option>
                  <option value="other">Other</option>
                </Select>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${f.name}`}
                  className="hover:text-destructive"
                  onClick={() => {
                    setDialogFiles(dialogFiles.filter((_, idx) => idx !== i))
                    setDialogFileTypes(dialogFileTypes.filter((_, idx) => idx !== i))
                  }}
                >
                  <X />
                </Button>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setShowUploadDialog(false); setDialogFiles([]); setDialogFileTypes([]) }}>Cancel</Button>
            <Button onClick={handleConfirmUpload}>Upload</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
                className="py-2 px-4 rounded-xl text-xs font-semibold text-white cursor-pointer transition-all bg-primary hover:bg-primary/90"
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
