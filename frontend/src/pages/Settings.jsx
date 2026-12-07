import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Camera, LogOut } from "lucide-react"
import { toast } from "sonner"
import api from "@/lib/api"
import { queryClient } from "@/lib/queryClient"
import { keys, useProfile, refresh } from "@/lib/queries"
import useAuthStore from "@/stores/authStore"
import PageLoader from "@/components/PageLoader"
import LoadError from "@/components/LoadError"
import ProfilePictureAvatar from "@/components/ProfilePictureAvatar"
import UsageCard from "@/components/usage/UsageCard"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { PageHeader } from "@/components/ui/page-header"

function Profile({ user }) {
  const fetchUser = useAuthStore((s) => s.fetchUser)
  const input = useRef(null)
  const [busy, setBusy] = useState(false)

  const saved = (url, message) => {
    queryClient.setQueryData(keys.profile, (old) => old && { ...old, profile_picture_url: url })
    refresh(keys.profile)
    fetchUser(true)
    toast.success(message)
  }

  const upload = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = "" // so choosing the same file again still fires
    if (!file) return
    if (!file.type.startsWith("image/")) return toast.error("Please select an image file")
    if (file.size > 5 * 1024 * 1024) return toast.error("File size must be less than 5MB")

    const body = new FormData()
    body.append("file", file)
    setBusy(true)
    try {
      const res = await api.post("/profile/picture/upload", body, { headers: { "Content-Type": "multipart/form-data" } })
      saved(res.data.profile_picture_url, "Profile picture updated")
    } catch (error) {
      toast.error(error.response?.data?.detail || "Failed to upload profile picture")
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    setBusy(true)
    try {
      await api.delete("/profile/picture")
      saved(null, "Profile picture removed")
    } catch (error) {
      toast.error(error.response?.data?.detail || "Failed to remove profile picture")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="p-6">
      <h2 className="mb-5 text-xl font-semibold text-foreground">Profile</h2>
      <div className="flex flex-wrap items-center gap-5">
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={busy}
          aria-label="Change profile picture"
          className="group relative shrink-0 cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          <ProfilePictureAvatar key={user.profile_picture_url} profilePictureUrl={user.profile_picture_url} username={user.username} size="xl" />
          <span className="absolute bottom-0 right-0 flex size-8 items-center justify-center rounded-full border border-border bg-card text-soft group-hover:text-brand">
            <Camera className="size-4" />
          </span>
        </button>
        <input ref={input} type="file" accept="image/*" className="hidden" onChange={upload} />
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold text-foreground">{user.username}</p>
          <p className="truncate text-sm text-muted-foreground">{user.email}</p>
          <p className="text-sm capitalize text-muted-foreground">{user.role}</p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <p className="text-xs text-muted-foreground">{busy ? "Saving…" : "Click the picture to change it. JPG, PNG or WebP, up to 5MB."}</p>
        {user.profile_picture_url && <Button variant="link" size="sm" className="h-auto p-0" disabled={busy} onClick={remove}>Remove picture</Button>}
      </div>
    </Card>
  )
}

export default function SettingsPage() {
  const navigate = useNavigate()
  const logout = useAuthStore((s) => s.logout)
  const { data: user, isLoading, isError, error, refetch } = useProfile()

  useEffect(() => {
    if (isError && user) toast.error("Failed to refresh profile")
  }, [isError, user])

  if (isLoading) return <PageLoader label="Loading settings" />
  if (!user) return <LoadError error={error} onRetry={() => refetch()} />

  return (
    <div className="p-6">
      <div className="mx-auto max-w-2xl space-y-6">
        <PageHeader title="Settings" className="mb-0" />
        <Profile user={user} />
        <UsageCard />
        <Button variant="outline" onClick={() => { logout(); navigate("/login") }}><LogOut /> Log out</Button>
      </div>
    </div>
  )
}
