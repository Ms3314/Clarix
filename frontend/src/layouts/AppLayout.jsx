import { useLocation } from "react-router-dom"
import { SidebarProvider, SidebarTrigger, SidebarInset, useSidebar } from "@/components/ui/sidebar"
import { AppSidebar } from "@/components/AppSidebar"
import useUploadStore from "@/stores/uploadStore"
import { X, FileText, Loader2, CheckCircle, AlertCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

function UploadBanner() {
  const { queue, total, successCount, failCount, retryAll, clearAll } = useUploadStore()

  const active = queue.filter((q) => q.status === 'pending' || q.status === 'uploading')
  const done = queue.filter((q) => q.status === 'done')
  const failed = queue.filter((q) => q.status === 'error')
  const show = queue.length > 0

  if (!show) return null

  const allDone = active.length === 0

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 p-3 flex justify-center pointer-events-none">
      <div className="bg-card border border-border rounded-xl shadow-float px-4 py-3 flex items-center gap-4 pointer-events-auto max-w-lg w-full">
        {allDone ? (
          <div className="flex items-center gap-2 text-sm shrink-0">
            {failCount === 0 ? (
              <CheckCircle className="w-4 h-4 text-success" />
            ) : (
              <AlertCircle className="w-4 h-4 text-warning" />
            )}
          </div>
        ) : (
          <Loader2 className="w-4 h-4 text-brand animate-spin shrink-0" />
        )}

        <div className="flex-1 min-w-0">
          {allDone ? (
            <p className="text-xs font-medium text-foreground">
              {failCount === 0
                ? `Uploaded ${total} file${total !== 1 ? 's' : ''} successfully`
                : `${successCount} uploaded, ${failCount} failed`}
            </p>
          ) : (
            <div className="space-y-1">
              <p className="text-xs font-medium text-foreground">
                Uploading {done.length + failed.length}/{total} done
                <span className="text-muted-foreground font-normal ml-1">{active.length > 1 ? `${active.length} files in progress` : active[0]?.name}</span>
              </p>
              <div className="w-full h-1 bg-muted rounded-full overflow-hidden">
                <div
                  className="h-full bg-primary rounded-full transition-all duration-300"
                  style={{ width: `${((done.length + failed.length) / total) * 100}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {allDone && failed.length > 0 && (
          <Button variant="link" size="sm" onClick={retryAll}>
            Retry {failed.length > 1 ? `(${failed.length})` : ''}
          </Button>
        )}

        <Button variant="ghost" size="icon-sm" onClick={clearAll} aria-label="Dismiss">
          <X />
        </Button>
      </div>
    </div>
  )
}

// Phones get a bar with the menu button; --topbar is its height. On wider screens a hidden sidebar leaves only
// its button at the top-left, and --edge is the room that button needs.
function Content({ children }) {
  const { open } = useSidebar()
  const { pathname } = useLocation()
  return (
    <SidebarInset className={cn("min-w-0 bg-background min-h-screen [--edge:0px] [--topbar:2.5rem] md:[--topbar:0px]", !open && "md:[--edge:3rem]")}>
      <div className="flex h-10 shrink-0 items-center border-b border-border bg-card px-4 md:hidden">
        <SidebarTrigger aria-label="Show sidebar" />
      </div>
      {!open && (
        <SidebarTrigger aria-label="Show sidebar" title="Show sidebar" className="absolute left-2 top-2.5 z-20 hidden size-9 md:inline-flex" />
      )}
      {/* Learn runs edge to edge and makes room in its own header. */}
      <div className={cn("flex min-w-0 flex-1 flex-col", pathname !== "/learn" && "pl-[var(--edge)]")}>{children}</div>
      <UploadBanner />
    </SidebarInset>
  )
}

const AppLayout = ({ children }) => (
  <SidebarProvider>
    <AppSidebar />
    <Content>{children}</Content>
  </SidebarProvider>
)

export default AppLayout
