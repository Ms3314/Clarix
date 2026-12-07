import { useEffect } from "react"
import { useNavigate, useLocation } from "react-router-dom"
import {
  LayoutDashboard,
  LogOut,
  ChevronDown,
  BookOpen,
  BookOpenText,
  Settings,
  GraduationCap,
  Plus,
} from "lucide-react"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import ThemeToggle from "@/components/ThemeToggle"
import ProfilePictureAvatar from "@/components/ProfilePictureAvatar"
import SidebarChats from "@/components/learn/SidebarChats"
import SidebarUsage from "@/components/usage/SidebarUsage"
import { Button } from "@/components/ui/button"
import useLearnStore from "@/stores/learnStore"
import useAuthStore from "@/stores/authStore"
import { useClassroomList } from "@/lib/queries"

export const AppSidebar = ({ ...props }) => {
  const navigate = useNavigate()
  const location = useLocation()
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  const fetchUser = useAuthStore((s) => s.fetchUser)
  const { data: classrooms = [] } = useClassroomList()
  const openSession = useLearnStore((s) => s.openSession)
  const { setOpenMobile } = useSidebar()
  const onLearn = location.pathname === "/learn"

  const newConversation = () => {
    openSession(null)
    setOpenMobile(false)
  }

  useEffect(() => {
    fetchUser()
  }, [])

  const handleLogout = () => {
    logout()
    navigate("/login")
  }

  const isActive = (path) => location.pathname === path
  const isClassroomActive = (id) => location.pathname === `/classroom/${id}` || location.pathname.startsWith(`/classroom/${id}/`)

  return (
    <Sidebar collapsible="offcanvas" className="border-r border-border" {...props}>
      <SidebarHeader className="border-b border-border pb-3">
        <SidebarMenu>
          <SidebarMenuItem className="flex items-center">
            <SidebarMenuButton size="lg" onClick={() => navigate("/dashboard")} className="hover:bg-sidebar-accent transition-colors">
              <div className="flex items-center gap-2.5">
                <img src="/icon.png" className="w-8 h-8 rounded-lg object-contain" />
                <div className="flex flex-col leading-none">
                  <span className="font-semibold text-lg tracking-tight">Clarix</span>
                  {user?.role === 'teacher' && (
                    <span className="flex items-center gap-1 text-2xs font-semibold text-warning tracking-wider mt-0.5">
                      <GraduationCap className="w-3 h-3" />
                      Teacher
                    </span>
                  )}
                </div>
              </div>
            </SidebarMenuButton>
            <ThemeToggle />
            <SidebarTrigger className="text-subtle hover:text-soft" />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent className="gap-0 py-3">
        <SidebarGroup className="shrink-0 pb-0">
          <SidebarGroupContent>
            <SidebarMenu className="px-2 space-y-0.5">
              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive={isActive("/dashboard")}
                  tooltip="Dashboard"
                  onClick={() => navigate("/dashboard")}
                  className={`rounded-lg text-sm transition-colors ${
                    isActive("/dashboard")
                      ? "bg-primary/10 text-brand font-semibold"
                      : "text-soft hover:bg-sidebar-accent"
                  }`}
                >
                  <LayoutDashboard className="w-4 h-4" />
                  <span>Dashboard</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive={isActive("/learn")}
                  tooltip="Learn"
                  onClick={() => navigate("/learn")}
                  className={`rounded-lg text-sm transition-colors ${
                    isActive("/learn")
                      ? "bg-primary/10 text-brand font-semibold"
                      : "text-soft hover:bg-sidebar-accent"
                  }`}
                >
                  <BookOpenText className="w-4 h-4" />
                  <span>Learn</span>
                </SidebarMenuButton>
                {onLearn && (
                  <Button
                    variant="outline"
                    size="icon-sm"
                    className="absolute right-1 top-1 size-6"
                    aria-label="New conversation"
                    title="New conversation"
                    onClick={newConversation}
                  >
                    <Plus />
                  </Button>
                )}
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {onLearn && <SidebarChats />}

        {classrooms.length > 0 && (
          <Collapsible defaultOpen className={`group/collapsible mt-1 shrink-0 ${onLearn ? "max-h-52 overflow-y-auto border-t border-border" : ""}`}>
            <SidebarGroup>
              <SidebarGroupLabel asChild>
                <CollapsibleTrigger className="text-2xs  tracking-wider text-subtle uppercase px-4 py-1.5 hover:bg-sidebar-accent rounded-lg mx-2 transition-colors">
                  <span className="flex items-center gap-2">
                    Classrooms
                    <ChevronDown className="w-3 h-3 ml-auto transition-transform group-data-[state=open]/collapsible:rotate-180" />
                  </span>
                </CollapsibleTrigger>
              </SidebarGroupLabel>
              <CollapsibleContent>
                <SidebarGroupContent>
                  <SidebarMenu className="px-2 space-y-0.5">
                    {classrooms.map((classroom) => (
                      <SidebarMenuItem key={classroom.id}>
                        <SidebarMenuButton
                          isActive={isClassroomActive(classroom.id)}
                          tooltip={classroom.name}
                          onClick={() => navigate(`/classroom/${classroom.id}`)}
                          className={`rounded-lg text-sm transition-colors ${
                            isClassroomActive(classroom.id)
                              ? "bg-primary/10 text-brand font-semibold"
                              : "text-soft hover:bg-sidebar-accent"
                          }`}
                        >
                          <BookOpen className="w-4 h-4" />
                          <span>{classroom.name}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    ))}
                  </SidebarMenu>
                </SidebarGroupContent>
              </CollapsibleContent>
            </SidebarGroup>
          </Collapsible>
        )}
      </SidebarContent>

      <SidebarFooter className="border-t border-border pt-2">
        {onLearn && <SidebarUsage />}
        <SidebarMenu className="px-2">
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton size="lg" className="rounded-lg hover:bg-sidebar-accent transition-colors">
                  <ProfilePictureAvatar 
                    profilePictureUrl={user?.profile_picture_url}
                    username={user?.username}
                    size="sm"
                  />
                  <div className="flex flex-col gap-0.5 leading-none text-left">
                    <span className="font-semibold text-sm text-foreground">{user?.username || "User"}</span>
                    <span className="text-2xs text-muted-foreground font-medium capitalize">{user?.role}</span>
                  </div>
                  <ChevronDown className="w-3.5 h-3.5 ml-auto text-subtle" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="right"
                align="end"
                sideOffset={4}
                className="w-[200px] rounded-xl border border-border bg-card shadow-lg p-1"
              >
                <DropdownMenuItem
                  onClick={() => navigate("/settings")}
                  className="rounded-lg text-sm text-soft hover:bg-sidebar-accent cursor-pointer"
                >
                  <Settings className="mr-2 w-4 h-4" />
                  Settings
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={handleLogout}
                  className="rounded-lg text-sm text-soft hover:bg-sidebar-accent cursor-pointer"
                >
                  <LogOut className="mr-2 w-4 h-4" />
                  Logout
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
  )
}
