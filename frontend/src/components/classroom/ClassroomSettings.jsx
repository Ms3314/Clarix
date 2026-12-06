import { useState, useRef, useEffect } from 'react'
import {
  Save, Upload, Shuffle, Globe, Lock, Sigma, FlaskConical, ScrollText,
  BookOpen, HelpCircle, Megaphone,
} from 'lucide-react'
import api from '@/lib/api'
import { toast } from 'sonner'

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
  { key: 'resources_enabled', label: 'Resources', desc: 'Allow file uploads and document management', icon: BookOpen },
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
    <div className="space-y-8 animate-fade-in max-w-4xl">
      {/* Banner */}
      <div className="relative rounded-xl overflow-hidden bg-border h-40 sm:h-48">
        {(bannerPreview || banner) && (
          <img
            src={bannerPreview || banner}
            alt="Classroom banner"
            className="w-full h-full object-cover"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent" />
        <div className="absolute bottom-3 left-3 flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleBannerSelect}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-card/90 rounded-lg hover:bg-card transition-colors text-soft cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            {bannerFile ? 'Change' : 'Upload'}
          </button>
          <button
            type="button"
            onClick={randomBanner}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-card/90 rounded-lg hover:bg-card transition-colors text-soft cursor-pointer"
          >
            <Shuffle className="w-3.5 h-3.5" />
            Random
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Main Details */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-card rounded-xl border border-border shadow-sm">
            <div className="px-6 py-4 border-b border-border">
              <h3 className="text-sm font-bold uppercase tracking-widest text-soft">Class Details</h3>
            </div>
            <div className="p-6 space-y-5">
              <div>
                <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground block mb-2">
                  Class name <span className="text-red-400">*</span>
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-input text-sm bg-card text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground block mb-2">
                  Subject
                </label>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. Mathematics, Science, History"
                  className="w-full px-4 py-3 rounded-xl border border-input text-sm bg-card text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground block mb-2">
                  Description
                </label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  className="w-full px-4 py-3 rounded-xl border border-input text-sm bg-card text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all resize-none"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground block mb-2">
                  Syllabus
                </label>
                <textarea
                  value={syllabus}
                  onChange={(e) => setSyllabus(e.target.value)}
                  rows={6}
                  placeholder={'One chapter or topic per line, e.g.\nScheduling: Introduction\nPaging: Faster Translations (TLBs)'}
                  className="w-full px-4 py-3 rounded-xl border border-input text-sm bg-card text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all resize-y"
                />
                <p className="text-xs text-muted-foreground mt-1.5">
                  The AI tutor declines questions outside this list. If it is empty, the tutor goes by the class name, subject and description.
                </p>
              </div>
            </div>
          </div>

          {/* Feature Toggles */}
          <div className="bg-card rounded-xl border border-border shadow-sm">
            <div className="px-6 py-4 border-b border-border">
              <h3 className="text-sm font-bold uppercase tracking-widest text-soft">Features</h3>
            </div>
            <div className="p-6 space-y-4">
              {FEATURES.map((feat) => {
                const enabled = features[feat.key]
                const Icon = feat.icon
                return (
                  <div
                    key={feat.key}
                    className="flex items-center justify-between p-4 rounded-xl border border-border bg-surface/30"
                  >
                    <div className="flex items-center gap-3">
                      <div className={`p-2 rounded-lg ${enabled ? 'bg-primary/10 text-brand' : 'bg-muted text-muted-foreground'}`}>
                        <Icon className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-soft">{feat.label}</p>
                        <p className="text-xs text-muted-foreground">{feat.desc}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleFeature(feat.key)}
                      className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer ${
                        enabled ? 'bg-primary' : 'bg-border'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 w-5 h-5 bg-card rounded-full shadow-sm transition-transform ${
                          enabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          {/* Icon */}
          <div className="bg-card rounded-xl border border-border shadow-sm">
            <div className="px-6 py-4 border-b border-border">
              <h3 className="text-sm font-bold uppercase tracking-widest text-soft">Icon</h3>
            </div>
            <div className="p-6 space-y-3">
              {ICONS.map((ic) => {
                const Icon = ic.icon
                const selected = icon === ic.value
                return (
                  <button
                    key={ic.value}
                    type="button"
                    onClick={() => setIcon(ic.value)}
                    className={`w-full flex items-center gap-3 p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      selected
                        ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                        : 'border-input bg-card hover:border-input'
                    }`}
                  >
                    <div className={`p-2 rounded-lg ${selected ? 'bg-primary/10 text-brand' : 'bg-muted text-muted-foreground'}`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <span className={`text-sm font-semibold ${selected ? 'text-brand' : 'text-soft'}`}>
                      {ic.label}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Visibility */}
          <div className="bg-card rounded-xl border border-border shadow-sm">
            <div className="px-6 py-4 border-b border-border">
              <h3 className="text-sm font-bold uppercase tracking-widest text-soft">Visibility</h3>
            </div>
            <div className="p-6 space-y-3">
              <button
                type="button"
                onClick={() => setIsPublic(true)}
                className={`w-full flex items-center gap-3 p-4 rounded-xl border text-left transition-all cursor-pointer ${
                  isPublic
                    ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                    : 'border-input bg-card hover:border-input'
                }`}
              >
                <div className={`p-2 rounded-lg ${isPublic ? 'bg-primary/10 text-brand' : 'bg-muted text-muted-foreground'}`}>
                  <Globe className="w-4 h-4" />
                </div>
                <div>
                  <p className={`text-sm font-semibold ${isPublic ? 'text-brand' : 'text-soft'}`}>Public</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Anyone with the code can join</p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setIsPublic(false)}
                className={`w-full flex items-center gap-3 p-4 rounded-xl border text-left transition-all cursor-pointer ${
                  !isPublic
                    ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                    : 'border-input bg-card hover:border-input'
                }`}
              >
                <div className={`p-2 rounded-lg ${!isPublic ? 'bg-primary/10 text-brand' : 'bg-muted text-muted-foreground'}`}>
                  <Lock className="w-4 h-4" />
                </div>
                <div>
                  <p className={`text-sm font-semibold ${!isPublic ? 'text-brand' : 'text-soft'}`}>Private</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Only invited students can join</p>
                </div>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Save */}
      <div className="flex items-center justify-end gap-3 pb-8">
        <button
          onClick={handleSave}
          disabled={saving || !name.trim()}
          className="flex items-center gap-2 px-6 py-2.5 text-sm font-semibold rounded-xl bg-primary text-white hover:bg-[#3d6b4c] disabled:bg-border disabled:text-muted-foreground transition-all cursor-pointer"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Saving...' : 'Save Changes'}
        </button>
      </div>
    </div>
  )
}
