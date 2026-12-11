import { useState, useRef, useEffect } from 'react'
import {
  Save, Upload, Shuffle, Globe, Lock, Sigma, FlaskConical, ScrollText,
  BookOpen, HelpCircle, Megaphone,
} from 'lucide-react'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input, Textarea, Label } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { OptionCard } from '@/components/ui/option-card'
import { toast } from 'sonner'
import { SyllabusUpload } from '@/components/classroom/SyllabusUpload'

const BANNERS = [
  'https://images.unsplash.com/photo-1503676260728-1c00da094a0b?w=800&h=200&fit=crop',
  'https://images.unsplash.com/photo-1523050854058-8df90110c7f1?w=800&h=200&fit=crop',
  'https://images.unsplash.com/photo-1497633762265-9d179a990aa6?w=800&h=200&fit=crop',
  'https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?w=800&h=200&fit=crop',
  'https://images.unsplash.com/photo-1434030216411-0b793f4b4173?w=800&h=200&fit=crop',
  'https://images.unsplash.com/photo-1509062522246-3755977927d7?w=800&h=200&fit=crop',
]

const ICONS = [
  { value: 'sigma', label: 'Sigma', icon: Sigma },
  { value: 'flask', label: 'Flask', icon: FlaskConical },
  { value: 'scroll', label: 'Scroll', icon: ScrollText },
]

const FEATURES = [
  { key: 'resources_enabled', label: 'Resources', desc: 'Let students read the class resources', icon: BookOpen },
  { key: 'quizzes_enabled', label: 'Quizzes', desc: 'Enable quiz creation and attempts', icon: HelpCircle },
  { key: 'announcements_enabled', label: 'Announcements', desc: 'Post and view class announcements', icon: Megaphone },
]

export default function ClassroomSettings({ classroom, numericId, onSaved }) {
  const fileInputRef = useRef(null)
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState(classroom?.name || '')
  const [subject, setSubject] = useState(classroom?.subject || '')
  const [description, setDescription] = useState(classroom?.description || '')
  const [syllabus, setSyllabus] = useState(classroom?.syllabus || '')
  const [icon, setIcon] = useState(classroom?.icon || 'sigma')
  const [banner, setBanner] = useState(classroom?.banner || '')
  const [bannerFile, setBannerFile] = useState(null)
  const [bannerPreview, setBannerPreview] = useState(null)
  const [isPublic, setIsPublic] = useState(classroom?.is_public ?? true)
  const [features, setFeatures] = useState({
    resources_enabled: classroom?.resources_enabled ?? true,
    quizzes_enabled: classroom?.quizzes_enabled ?? true,
    announcements_enabled: classroom?.announcements_enabled ?? true,
  })

  useEffect(() => {
    if (classroom) {
      setName(classroom.name || '')
      setSubject(classroom.subject || '')
      setDescription(classroom.description || '')
      setSyllabus(classroom.syllabus || '')
      setIcon(classroom.icon || 'sigma')
      setBanner(classroom.banner || '')
      setIsPublic(classroom.is_public ?? true)
      setFeatures({
        resources_enabled: classroom.resources_enabled ?? true,
        quizzes_enabled: classroom.quizzes_enabled ?? true,
        announcements_enabled: classroom.announcements_enabled ?? true,
      })
      setBannerFile(null)
      setBannerPreview(null)
    }
  }, [classroom])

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
  }

  const randomBanner = () => {
    const available = BANNERS.filter((b) => b !== banner)
    setBanner(available[Math.floor(Math.random() * available.length)])
    setBannerFile(null)
    if (bannerPreview) {
      URL.revokeObjectURL(bannerPreview)
      setBannerPreview(null)
    }
  }

  const handleSave = async () => {
    if (!name.trim()) {
      toast.error('Class name is required')
      return
    }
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
          console.warn('Banner upload failed:', uploadErr.message)
        }
      }

      const { data } = await api.put(`/classrooms/${numericId}`, {
        name: name.trim(),
        subject: subject.trim(),
        description: description.trim(),
        syllabus: syllabus.trim(),
        icon,
        banner: bannerUrl,
        is_public: isPublic,
        ...features,
      })
      toast.success('Settings saved')
      onSaved?.(data)
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save settings')
    } finally {
      setSaving(false)
    }
  }

  const toggleFeature = (key) => {
    setFeatures((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  return (
    <div className="max-w-4xl space-y-6 animate-fade-in">
      <div className="relative h-40 overflow-hidden rounded-xl bg-muted sm:h-48">
        {(bannerPreview || banner) && (
          <img src={bannerPreview || banner} alt="Classroom banner" className="h-full w-full object-cover" />
        )}
        <div className="absolute bottom-3 left-3 flex items-center gap-2">
          <input ref={fileInputRef} type="file" accept="image/*" onChange={handleBannerSelect} className="hidden" />
          <Button type="button" variant="secondary" size="sm" onClick={() => fileInputRef.current?.click()}>
            <Upload />
            {bannerFile ? 'Change' : 'Upload'}
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={randomBanner}>
            <Shuffle />
            Random
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card className="space-y-5 p-6">
            <h2 className="text-xl font-semibold text-foreground">Class details</h2>
            <div>
              <Label htmlFor="class-name">Class name</Label>
              <Input id="class-name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div>
              <Label htmlFor="class-subject">Subject</Label>
              <Input id="class-subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Mathematics, Science, History" />
            </div>
            <div>
              <Label htmlFor="class-description">Description</Label>
              <Textarea id="class-description" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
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
                rows={6}
                placeholder={'One chapter or topic per line, e.g.\nScheduling: Introduction\nPaging: Faster Translations (TLBs)'}
              />
              <p className="mt-1.5 text-xs text-muted-foreground">
                The AI tutor declines questions outside this list. If it is empty, the tutor goes by the class name, subject and description.
              </p>
            </div>
          </Card>

          <Card className="p-6">
            <h2 className="mb-2 text-xl font-semibold text-foreground">Features</h2>
            <div className="divide-y divide-border">
              {FEATURES.map((feat) => (
                <div key={feat.key} className="flex items-center justify-between gap-4 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <feat.icon className="size-4 shrink-0 text-brand" />
                    <div>
                      <p className="text-sm font-medium text-foreground">{feat.label}</p>
                      <p className="text-xs text-muted-foreground">{feat.desc}</p>
                    </div>
                  </div>
                  <Switch label={feat.label} checked={features[feat.key]} onChange={() => toggleFeature(feat.key)} />
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="space-y-3 p-6">
            <h2 className="text-xl font-semibold text-foreground">Icon</h2>
            {ICONS.map((ic) => (
              <OptionCard key={ic.value} icon={ic.icon} title={ic.label} selected={icon === ic.value} onClick={() => setIcon(ic.value)} />
            ))}
          </Card>

          <Card className="space-y-3 p-6">
            <h2 className="text-xl font-semibold text-foreground">Visibility</h2>
            <OptionCard icon={Globe} title="Public" description="Anyone with the code can join" selected={isPublic} onClick={() => setIsPublic(true)} />
            <OptionCard icon={Lock} title="Private" description="Only invited students can join" selected={!isPublic} onClick={() => setIsPublic(false)} />
          </Card>
        </div>
      </div>

      <div className="flex justify-end pb-8">
        <Button onClick={handleSave} disabled={saving || !name.trim()}>
          <Save />
          {saving ? 'Saving…' : 'Save changes'}
        </Button>
      </div>
    </div>
  )
}
