import ProfilePictureAvatar from "@/components/ProfilePictureAvatar"

export default function StudentProfileCard({ student }) {
  return (
    <div className="flex items-center gap-3 p-3 rounded-lg hover:bg-sidebar-accent transition-colors">
      <ProfilePictureAvatar 
        profilePictureUrl={student?.profile_picture_url}
        username={student?.username}
        size="md"
      />
      <div className="flex-1">
        <p className="font-semibold text-sm text-foreground">{student?.username}</p>
        <p className="text-xs text-muted-foreground">{student?.email}</p>
      </div>
    </div>
  )
}
