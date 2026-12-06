import React, { useState } from "react";
import { X, Sigma, FlaskConical, Scroll, Shuffle } from "lucide-react";

export default ({ onClose, onSave }) => {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [icon, setIcon] = useState("sigma");

  const generateCode = (prefix) => {
    const p = prefix.slice(0, 3).toUpperCase().padEnd(3, "X");
    const rNum = Math.floor(100 + Math.random() * 899);
    return `${p}-${rNum}Z`;
  };

  const [inviteCode, setInviteCode] = useState(generateCode("CLX"));

  const randomizeCode = () => {
    setInviteCode(generateCode(name || "CLX"));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({ name, description, invite_code: inviteCode, icon });
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in select-none">
      <div className="w-full max-w-md rounded-2xl border p-6 space-y-6 shadow-xl relative bg-card border-border text-foreground">
        <button
          onClick={onClose}
          className="absolute right-4 top-4 text-muted-foreground hover:text-soft transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div>
          <h2 className="text-xl font-bold font-sans tracking-tight">Create Classroom</h2>
          <p className="text-xs mt-0.5 text-muted-foreground">
            Bootstrap a new active study workspace environment.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 font-sans">
          <div className="space-y-1.5">
            <label className="text-2xs  uppercase tracking-wider text-muted-foreground block">
              Classroom/Course Title
            </label>
            <input
              type="text"
              className="w-full rounded-xl border px-4 py-2.5 text-xs focus:ring-1 focus:outline-none transition-all duration-200 bg-surface border-input text-foreground placeholder:text-muted-foreground focus:border-primary focus:ring-primary"
              placeholder="e.g. Chemistry Basics, Math 101"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (e.target.value.length > 2) {
                  setInviteCode(generateCode(e.target.value));
                }
              }}
              required
              autoFocus
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-2xs  uppercase tracking-wider text-muted-foreground block">
              Description
            </label>
            <textarea
              className="w-full rounded-xl border px-4 py-2.5 text-xs focus:ring-1 focus:outline-none transition-all duration-200 bg-surface border-input text-foreground placeholder:text-muted-foreground focus:border-primary focus:ring-primary"
              placeholder="Brief description of this classroom"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-2xs  uppercase tracking-wider text-muted-foreground block">
              Invite Code
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                className="flex-1 rounded-xl border px-4 py-2.5 text-xs focus:outline-none  font-bold uppercase tracking-wider bg-surface border-input text-brand"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                required
              />
              <button
                type="button"
                onClick={randomizeCode}
                className="p-2.5 rounded-xl border flex items-center justify-center cursor-pointer transition-colors border-border hover:bg-surface text-muted-foreground bg-card"
                title="Randomize Code"
              >
                <Shuffle className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-2xs  uppercase tracking-wider text-muted-foreground block">
              Subject Emblem
            </label>
            <div className="flex items-center gap-3">
              {["sigma", "flask", "scroll"].map((iconOpt) => (
                <button
                  key={iconOpt}
                  type="button"
                  onClick={() => setIcon(iconOpt)}
                  className={`flex-1 flex items-center justify-center p-3 rounded-xl border cursor-pointer transition-all ${
                    icon === iconOpt
                      ? "bg-green-100/20 border-primary text-brand font-bold"
                      : "bg-surface border-border text-muted-foreground hover:bg-card"
                  }`}
                >
                  {iconOpt === "sigma" && <Sigma className="w-4 h-4" />}
                  {iconOpt === "flask" && <FlaskConical className="w-4 h-4" />}
                  {iconOpt === "scroll" && <Scroll className="w-4 h-4" />}
                  <span className="text-2xs  uppercase ml-1.5 leading-none">{iconOpt}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="pt-4 flex gap-3">
            <button
              onClick={onClose}
              type="button"
              className="flex-1 py-2.5 px-4 text-xs font-semibold rounded-xl border cursor-pointer transition-colors border-border hover:bg-surface text-muted-foreground bg-card"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!name.trim()}
              className="flex-1 py-2.5 px-4 text-xs font-semibold rounded-xl text-white cursor-pointer transition-all duration-200 bg-primary hover:bg-[#32533c] disabled:bg-muted disabled:text-muted-foreground"
            >
              Create Classroom
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
