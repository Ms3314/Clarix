import { useState, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Plus, X, Globe, Lock, Shuffle, Search, Camera, Trash2 } from 'lucide-react'
import api from '@/lib/api'
import { refreshClassroomList } from '@/lib/queries'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Input, Textarea, Label } from '@/components/ui/input'
import { OptionCard } from '@/components/ui/option-card'
import { PageHeader } from '@/components/ui/page-header'
import { Tabs } from '@/components/ui/tabs'
import { SyllabusUpload } from '@/components/classroom/SyllabusUpload'

const BANNER_COLORS = [
  { name: 'Red', value: '#ef4444' },
  { name: 'Orange', value: '#f97316' },
  { name: 'Amber', value: '#f59e0b' },
  { name: 'Yellow', value: '#eab308' },
  { name: 'Lime', value: '#84cc16' },
  { name: 'Green', value: '#22c55e' },
  { name: 'Emerald', value: '#10b981' },
  { name: 'Teal', value: '#14b8a6' },
  { name: 'Cyan', value: '#06b6d4' },
  { name: 'Blue', value: '#3b82f6' },
  { name: 'Indigo', value: '#6366f1' },
  { name: 'Violet', value: '#8b5cf6' },
  { name: 'Purple', value: '#a855f7' },
  { name: 'Fuchsia', value: '#d946ef' },
  { name: 'Pink', value: '#ec4899' },
  { name: 'Rose', value: '#f43f5e' },
  { name: 'Slate', value: '#64748b' },
  { name: 'Zinc', value: '#71717a' },
]

const BANNER_GRADIENTS = [
  { name: 'Sunset', value: 'linear-gradient(135deg, #f97316, #ec4899)' },
  { name: 'Ocean', value: 'linear-gradient(135deg, #06b6d4, #3b82f6)' },
  { name: 'Forest', value: 'linear-gradient(135deg, #22c55e, #10b981)' },
  { name: 'Lavender', value: 'linear-gradient(135deg, #8b5cf6, #ec4899)' },
  { name: 'Coral', value: 'linear-gradient(135deg, #f43f5e, #f97316)' },
  { name: 'Night', value: 'linear-gradient(135deg, #1e293b, #475569)' },
  { name: 'Mint', value: 'linear-gradient(135deg, #a7f3d0, #34d399)' },
  { name: 'Sky', value: 'linear-gradient(135deg, #7dd3fc, #60a5fa)' },
  { name: 'Warm', value: 'linear-gradient(135deg, #fde68a, #fb923c)' },
  { name: 'Berry', value: 'linear-gradient(135deg, #c084fc, #f472b6)' },
  { name: 'Slate', value: 'linear-gradient(135deg, #94a3b8, #475569)' },
  { name: 'Tropical', value: 'linear-gradient(135deg, #2dd4bf, #fbbf24)' },
]

const BANNER_IMAGES = [
  { url: 'https://images.unsplash.com/photo-1503676260728-1c00da094a0b?w=400&h=120&fit=crop', tags: ['education', 'books', 'study'] },
  { url: 'https://images.unsplash.com/photo-1523050854058-8df90110c7f1?w=400&h=120&fit=crop', tags: ['education', 'graduation', 'students'] },
  { url: 'https://images.unsplash.com/photo-1497633762265-9d179a990aa6?w=400&h=120&fit=crop', tags: ['books', 'library', 'education'] },
  { url: 'https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?w=400&h=120&fit=crop', tags: ['study', 'writing', 'education'] },
  { url: 'https://images.unsplash.com/photo-1434030216411-0b793f4b4173?w=400&h=120&fit=crop', tags: ['education', 'classroom', 'school'] },
  { url: 'https://images.unsplash.com/photo-1509062522246-3755977927d7?w=400&h=120&fit=crop', tags: ['education', 'learning', 'study'] },
  { url: 'https://images.unsplash.com/photo-1513542789411-b6a5d4f31634?w=400&h=120&fit=crop', tags: ['mountains', 'nature', 'landscape'] },
  { url: 'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=400&h=120&fit=crop', tags: ['mountains', 'nature', 'landscape', 'minimal'] },
  { url: 'https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?w=400&h=120&fit=crop', tags: ['nature', 'forest', 'green'] },
  { url: 'https://images.unsplash.com/photo-1447752875215-b2761acb3c5d?w=400&h=120&fit=crop', tags: ['nature', 'forest', 'green', 'minimal'] },
  { url: 'https://images.unsplash.com/photo-1518173946687-a36f968f9832?w=400&h=120&fit=crop', tags: ['dark', 'minimal', 'abstract'] },
  { url: 'https://images.unsplash.com/photo-1541701494587-cb58502866ab?w=400&h=120&fit=crop', tags: ['abstract', 'colorful', 'art'] },
  { url: 'https://images.unsplash.com/photo-1558591710-4b4a1ae0f04d?w=400&h=120&fit=crop', tags: ['abstract', 'minimal', 'waves'] },
  { url: 'https://images.unsplash.com/photo-1505144808419-1957a94ca61e?w=400&h=120&fit=crop', tags: ['ocean', 'nature', 'minimal', 'blue'] },
  { url: 'https://images.unsplash.com/photo-1518837695005-2083093ee35b?w=400&h=120&fit=crop', tags: ['ocean', 'nature', 'blue', 'minimal'] },
  { url: 'https://images.unsplash.com/photo-1469474968028-56623f02e42e?w=400&h=120&fit=crop', tags: ['nature', 'landscape', 'mountains'] },
  { url: 'https://images.unsplash.com/photo-1426604966848-d7adac402bff?w=400&h=120&fit=crop', tags: ['mountains', 'nature', 'landscape', 'minimal'] },
  { url: 'https://images.unsplash.com/photo-1504384308090-c894fdcc538d?w=400&h=120&fit=crop', tags: ['city', 'urban', 'architecture'] },
  { url: 'https://images.unsplash.com/photo-1487958449943-2429e8be8625?w=400&h=120&fit=crop', tags: ['architecture', 'minimal', 'modern'] },
  { url: 'https://images.unsplash.com/photo-1518005020951-eccb494ad742?w=400&h=120&fit=crop', tags: ['minimal', 'abstract', 'art'] },
  { url: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=400&h=120&fit=crop', tags: ['abstract', 'dark', 'minimal', 'art'] },
  { url: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=400&h=120&fit=crop', tags: ['nature', 'landscape', 'water'] },
  { url: 'https://images.unsplash.com/photo-1475924156734-496f6cac6ec1?w=400&h=120&fit=crop', tags: ['nature', 'lake', 'mountains', 'minimal'] },
  { url: 'https://images.unsplash.com/photo-1586348943529-beaae6c28db9?w=400&h=120&fit=crop', tags: ['nature', 'green', 'forest', 'minimal'] },
]

const COVER_TABS = [
  { key: 'colors', label: 'Colours' },
  { key: 'gradients', label: 'Gradients' },
  { key: 'images', label: 'Images' },
  { key: 'upload', label: 'Upload' },
]

const SWATCH = 'cursor-pointer rounded-lg border-2 border-transparent hover:border-input focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

const generateCode = (prefix) => {
  const p = prefix.slice(0, 3).toUpperCase().padEnd(3, 'X')
  const rNum = Math.floor(100 + Math.random() * 899)
  return `${p}-${rNum}Z`
}

export default () => {
  const navigate = useNavigate()
  const fileInputRef = useRef(null)
  const [name, setName] = useState('')
  const [subject, setSubject] = useState('')
  const [description, setDescription] = useState('')
  const [syllabus, setSyllabus] = useState('')
  const [banner, setBanner] = useState('')
  const [bannerFile, setBannerFile] = useState(null)
  const [bannerPreview, setBannerPreview] = useState(null)
  const [selectedBannerColor, setSelectedBannerColor] = useState('')
  const [selectedBannerGradient, setSelectedBannerGradient] = useState('')
  const [showCoverPicker, setShowCoverPicker] = useState(false)
  const [coverTab, setCoverTab] = useState('colors')
  const [imageSearch, setImageSearch] = useState('')
  const [isPublic, setIsPublic] = useState(true)
  const [inviteCode, setInviteCode] = useState(generateCode('CLX'))
  const [teacherEmail, setTeacherEmail] = useState('')
  const [coTeachers, setCoTeachers] = useState([])
  const [saving, setSaving] = useState(false)

  const handleBannerSelect = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) {
      toast.error('Please select an image file')
      return
    }
    setBannerFile(file)
    setBannerPreview(URL.createObjectURL(file))
    setBanner('')
    setSelectedBannerColor('')
    setSelectedBannerGradient('')
  }

  const handleColorSelect = (color) => {
    setSelectedBannerColor(color)
    setSelectedBannerGradient('')
    setBannerFile(null)
    if (bannerPreview) URL.revokeObjectURL(bannerPreview)
    setBannerPreview(null)
    setBanner('')
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleGradientSelect = (gradient) => {
    setSelectedBannerGradient(gradient)
    setSelectedBannerColor('')
    setBannerFile(null)
    if (bannerPreview) URL.revokeObjectURL(bannerPreview)
    setBannerPreview(null)
    setBanner('')
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleImageSelect = (url) => {
    setBanner(url)
    setSelectedBannerColor('')
    setSelectedBannerGradient('')
    setBannerFile(null)
    if (bannerPreview) URL.revokeObjectURL(bannerPreview)
    setBannerPreview(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const removeBanner = () => {
    setBannerFile(null)
    if (bannerPreview) URL.revokeObjectURL(bannerPreview)
    setBannerPreview(null)
    setBanner('')
    setSelectedBannerColor('')
    setSelectedBannerGradient('')
    setImageSearch('')
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const addCoTeacher = () => {
    const email = teacherEmail.trim()
    if (!email) return
    if (coTeachers.includes(email)) {
      toast.error('Teacher already added')
      return
    }
    setCoTeachers([...coTeachers, email])
    setTeacherEmail('')
  }

  const removeCoTeacher = (email) => {
    setCoTeachers(coTeachers.filter((e) => e !== email))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    try {
      let bannerUrl = banner

      if (bannerFile) {
        try {
          const formData = new FormData()
          formData.append('file', bannerFile)
          const { data } = await api.post('/classrooms/upload-banner', formData, {
            headers: { 'Content-Type': 'multipart/form-data' },
          })
          bannerUrl = data.url
        } catch (uploadErr) {
          console.warn('Banner upload failed, using default:', uploadErr.message)
        }
      }

      await api.post('/classrooms/', {
        name: name.trim(),
        description: description.trim(),
        subject: subject.trim(),
        syllabus: syllabus.trim(),
        banner: bannerUrl,
        banner_color: selectedBannerColor || selectedBannerGradient || '',
        is_public: isPublic,
        teacher_emails: coTeachers,
      })
      refreshClassroomList()
      toast.success('Classroom created!')
      navigate('/dashboard')
    } catch (err) {
      toast.error(err.response?.data?.detail || err.message || 'Failed to create classroom')
    } finally {
      setSaving(false)
    }
  }

  const matchingImages = imageSearch
    ? BANNER_IMAGES.filter((img) => img.tags.some((t) => t.includes(imageSearch.toLowerCase())))
    : BANNER_IMAGES

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6">
      <Button variant="ghost" size="sm" className="mb-3 -ml-3" onClick={() => navigate('/dashboard')}>
        <ArrowLeft />
        Dashboard
      </Button>
      <PageHeader title="Create classroom" />

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="relative h-48 overflow-hidden rounded-xl bg-muted sm:h-56">
          {selectedBannerGradient ? (
            <div className="h-full w-full" style={{ background: selectedBannerGradient }} />
          ) : selectedBannerColor ? (
            <div className="h-full w-full" style={{ backgroundColor: selectedBannerColor }} />
          ) : bannerPreview || banner ? (
            <img src={bannerPreview || banner} alt="Classroom banner" className="h-full w-full object-cover" />
          ) : null}

          <div className="absolute bottom-3 left-3 flex items-center gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setShowCoverPicker(true)}>
              <Camera />
              Change cover
            </Button>
            {(selectedBannerColor || selectedBannerGradient || banner || bannerFile) && (
              <Button type="button" variant="secondary" size="sm" onClick={removeBanner}>
                <Trash2 />
                Remove
              </Button>
            )}
          </div>
        </div>

        <Dialog open={showCoverPicker} onOpenChange={setShowCoverPicker}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Change cover</DialogTitle>
              <DialogDescription>Pick a colour, gradient or image, or upload your own.</DialogDescription>
            </DialogHeader>
            <Tabs value={coverTab} onChange={setCoverTab} tabs={COVER_TABS} />
            <div className="max-h-[300px] overflow-y-auto pt-4">
              {coverTab === 'colors' && (
                <div className="grid grid-cols-6 gap-2">
                  {BANNER_COLORS.map((c) => (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => { handleColorSelect(c.value); setShowCoverPicker(false) }}
                      aria-label={c.name}
                      title={c.name}
                      className={`${SWATCH} aspect-square w-full ${selectedBannerColor === c.value ? 'border-ink' : ''}`}
                      style={{ backgroundColor: c.value }}
                    />
                  ))}
                </div>
              )}

              {coverTab === 'gradients' && (
                <div className="grid grid-cols-3 gap-2">
                  {BANNER_GRADIENTS.map((g) => (
                    <button
                      key={g.name}
                      type="button"
                      onClick={() => { handleGradientSelect(g.value); setShowCoverPicker(false) }}
                      aria-label={g.name}
                      title={g.name}
                      className={`${SWATCH} h-14 w-full`}
                      style={{ background: g.value }}
                    />
                  ))}
                </div>
              )}

              {coverTab === 'images' && (
                <div className="space-y-3">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input value={imageSearch} onChange={(e) => setImageSearch(e.target.value)} placeholder="Search images…" aria-label="Search images" className="pl-9" />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {matchingImages.map((img) => (
                      <button
                        key={img.url}
                        type="button"
                        onClick={() => { handleImageSelect(img.url); setShowCoverPicker(false) }}
                        aria-label={`Cover image: ${img.tags.join(', ')}`}
                        className={`${SWATCH} aspect-[3/1] w-full overflow-hidden`}
                      >
                        <img src={img.url} alt="" className="h-full w-full object-cover" />
                      </button>
                    ))}
                  </div>
                  {matchingImages.length === 0 && (
                    <p className="py-4 text-center text-xs text-muted-foreground">No images found. Try a different search.</p>
                  )}
                </div>
              )}

              {coverTab === 'upload' && (
                <div className="flex flex-col items-center gap-3 py-6">
                  <p className="text-sm text-muted-foreground">Upload an image from your device</p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => { handleBannerSelect(e); setShowCoverPicker(false) }}
                    className="hidden"
                  />
                  <Button type="button" size="sm" onClick={() => fileInputRef.current?.click()}>Choose file</Button>
                </div>
              )}
            </div>
          </DialogContent>
        </Dialog>

        <Card className="space-y-5 p-6">
          <div>
            <Label htmlFor="class-name">Class name</Label>
            <Input
              id="class-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                if (e.target.value.length > 2) {
                  setInviteCode(generateCode(e.target.value))
                }
              }}
              placeholder="e.g. Mathematics 101"
              required
              autoFocus
            />
          </div>

          <div>
            <Label htmlFor="class-subject">Subject</Label>
            <Input id="class-subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Mathematics, Science, History" />
          </div>

          <div>
            <Label htmlFor="class-description">Description</Label>
            <Textarea id="class-description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Add a description for your classroom…" rows={3} />
          </div>

          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="class-syllabus">Syllabus</Label>
              <SyllabusUpload value={syllabus} onChange={setSyllabus} />
            </div>
            <Textarea
              id="class-syllabus"
              value={syllabus}
              onChange={(e) => setSyllabus(e.target.value)}
              placeholder={'One chapter or topic per line, e.g.\nScheduling: Introduction\nPaging: Faster Translations (TLBs)'}
              rows={5}
            />
            <p className="mt-1.5 text-xs text-muted-foreground">
              The AI tutor declines questions outside this list. If it is empty, the tutor goes by the class name, subject and description.
            </p>
          </div>

          <div>
            <Label htmlFor="co-teacher" className="mb-1">Co-teachers</Label>
            <p className="mb-2 text-xs text-muted-foreground">Add other teachers by email to co-teach this class.</p>
            {coTeachers.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-2">
                {coTeachers.map((email) => (
                  <Badge key={email}>
                    {email}
                    <button type="button" aria-label={`Remove ${email}`} onClick={() => removeCoTeacher(email)} className="cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <X className="size-3" />
                    </button>
                  </Badge>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <Input
                id="co-teacher"
                type="email"
                value={teacherEmail}
                onChange={(e) => setTeacherEmail(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addCoTeacher()
                  }
                }}
                placeholder="teacher@example.com"
              />
              <Button type="button" variant="outline" onClick={addCoTeacher}>
                <Plus />
                Add
              </Button>
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-sm font-medium text-soft">Visibility</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <OptionCard icon={Globe} title="Public" description="Anyone with the code can join" selected={isPublic} onClick={() => setIsPublic(true)} />
              <OptionCard icon={Lock} title="Private" description="Only invited students can join" selected={!isPublic} onClick={() => setIsPublic(false)} />
            </div>
          </div>

          <div>
            <Label htmlFor="invite-code">Invite code</Label>
            <div className="flex gap-2">
              <Input id="invite-code" value={inviteCode} onChange={(e) => setInviteCode(e.target.value.toUpperCase())} className="font-semibold uppercase tracking-widest" required />
              <Button type="button" variant="outline" size="icon" className="size-10 shrink-0" aria-label="New random code" onClick={() => setInviteCode(generateCode(name || 'CLX'))}>
                <Shuffle />
              </Button>
            </div>
          </div>
        </Card>

        <div className="flex justify-end gap-2 pb-8">
          <Button type="button" variant="outline" onClick={() => navigate('/dashboard')}>Cancel</Button>
          <Button type="submit" disabled={saving || !name.trim()}>{saving ? 'Creating…' : 'Create classroom'}</Button>
        </div>
      </form>
    </div>
  )
}
