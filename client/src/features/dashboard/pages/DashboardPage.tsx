import React, { useEffect, Suspense, useState } from "react";
import { useNavigate } from "react-router-dom";

import { Plus, Settings, Video, ArrowRight, UserCircle, Lock, MessageSquare, Globe, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

import { authStore } from "../../../stores/authStore";
import { uiStore } from "../../../stores/uiStore";

const CreateMeetingModal = React.lazy(() => import("../components/CreateMeetingModal"));
const SettingsModal = React.lazy(() => import("../../settings/components/SettingsModal"));

const DashboardPage: React.FC = () => {
  const navigate = useNavigate();

  const user = authStore((state) => state.user);
  const fetchCurrentUser = authStore((state) => state.fetchCurrentUser);
  const logout = authStore((state) => state.logout);

  const isCreateModalOpen = uiStore((state) => state.isCreateMeetingModalOpen);
  const openCreateModal = uiStore((state) => state.openCreateMeetingModal);
  const closeCreateModal = uiStore((state) => state.closeCreateMeetingModal);

  const isSettingsModalOpen = uiStore((state) => state.isSettingsModalOpen);
  const openSettingsModal = uiStore((state) => state.openSettingsModal);
  const closeSettingsModal = uiStore((state) => state.closeSettingsModal);

  const [joinMeetingCode, setJoinMeetingCode] = useState("");

  useEffect(() => {
    fetchCurrentUser();
  }, []);

  const getUserFirstName = () => {
    if (user?.name) {
      return user.name.split(" ")[0];
    }
    if (user?.email) {
      return user.email.split("@")[0];
    }
    return "there";
  };

  const handleJoinMeeting = () => {
    if (!joinMeetingCode.trim()) {
      return;
    }
    const meetingId = joinMeetingCode.trim().toUpperCase();
    // Navigate to meeting - backend will validate the meeting ID
    navigate(`/meet/${meetingId}`);
  };

  const handleJoinMeetingKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      handleJoinMeeting();
    }
  };

  return (
    <div className="min-h-screen bg-white">
      
      {/* HEADER */}
      <header className="sticky top-0 z-40 backdrop-blur-lg bg-white/80 border-b border-gray-200 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-20 flex items-center justify-between">

          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#60A5FA] flex items-center justify-center">
              <Video className="h-5 w-5 text-white" />
            </div>
            <h1 className="text-2xl font-bold text-[#1E3A8A]">
              HearMeOut
            </h1>
          </div>

          <div className="flex items-center gap-4">
            <Button variant="ghost" size="icon" onClick={openSettingsModal} className="text-gray-700 hover:text-gray-900">
              <Settings className="h-6 w-6" />
            </Button>
            <Button variant="ghost" size="icon" className="text-gray-700 hover:text-gray-900">
              <UserCircle className="h-6 w-6" />
            </Button>
            <span className="text-gray-700 font-medium text-lg">{user?.name || user?.email || "User"}</span>
            <Button 
              variant="ghost" 
              size="icon" 
              onClick={() => {
                logout();
                navigate('/signin');
              }}
              className="text-gray-700 hover:text-red-600"
              title="Logout"
            >
              <LogOut className="h-6 w-6" />
            </Button>
          </div>
        </div>
      </header>

      {/* MAIN */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        {/* Welcome Section */}
        <div className="text-center mb-12">
          <h2 className="text-5xl font-bold text-gray-900 mb-2">
            Welcome back, <span className="text-[#60A5FA]">{getUserFirstName()}</span>
          </h2>
          <p className="text-xl text-gray-700 mt-4 max-w-3xl mx-auto">
            Professional video calling with real-time sign language interpretation.
          </p>
          <p className="text-xl text-gray-700 max-w-3xl mx-auto">
            Break communication barriers and connect globally.
          </p>
        </div>

        {/* Two Main Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-16 max-w-5xl mx-auto">
          {/* Join Meeting Card */}
          <Card className="rounded-2xl border border-gray-200 shadow-sm hover:shadow-md transition-shadow">
            <CardContent className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-lg bg-[#60A5FA] flex items-center justify-center">
                  <Video className="h-5 w-5 text-white" />
                </div>
                <h3 className="text-2xl font-bold text-gray-900">Join Meeting</h3>
              </div>
              <p className="text-gray-600 mb-6">Enter code to join.</p>
              
              <div className="space-y-4">
                <Input
                  placeholder="Enter meeting code"
                  value={joinMeetingCode}
                  onChange={(e) => setJoinMeetingCode(e.target.value.toUpperCase())}
                  onKeyPress={handleJoinMeetingKeyPress}
                  className="w-full h-12 text-base border-gray-300 rounded-lg"
                  maxLength={10}
                />
                <Button
                  onClick={handleJoinMeeting}
                  className="w-full h-12 bg-gradient-to-r from-[#60A5FA] to-[#34D399] hover:from-[#4C90E8] hover:to-[#2EC584] text-white font-semibold rounded-lg text-base"
                >
                  Join Now
                  <ArrowRight className="ml-2 h-5 w-5" />
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Create Meeting Card */}
          <Card className="rounded-2xl border border-gray-200 shadow-sm hover:shadow-md transition-shadow">
            <CardContent className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-lg bg-[#34D399] flex items-center justify-center">
                  <Plus className="h-5 w-5 text-white" />
                </div>
                <h3 className="text-2xl font-bold text-gray-900">Create Meeting</h3>
              </div>
              <p className="text-gray-600 mb-6">Start instant meeting.</p>
              
              <div className="space-y-4 mb-6">
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="w-2 h-2 rounded-full bg-[#34D399]"></div>
                    <span className="text-gray-700">HD video & audio</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="w-2 h-2 rounded-full bg-[#34D399]"></div>
                    <span className="text-gray-700">Sign language interpretation</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="w-2 h-2 rounded-full bg-[#34D399]"></div>
                    <span className="text-gray-700">Screen sharing</span>
                  </div>
                </div>
              </div>
              
              <Button
                onClick={openCreateModal}
                className="w-full h-12 bg-[#34D399] hover:bg-[#2EC584] text-white font-semibold rounded-lg text-base"
              >
                Create Meeting
                <Plus className="ml-2 h-5 w-5" />
              </Button>
            </CardContent>
          </Card>
        </div>

        {/* Feature Highlights */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 max-w-5xl mx-auto mb-16">
          <div className="text-center">
            <div className="w-16 h-16 rounded-full bg-[#60A5FA] flex items-center justify-center mx-auto mb-4">
              <Lock className="h-8 w-8 text-white" />
            </div>
            <h3 className="text-xl font-bold text-gray-900 mb-2">Secure & Private</h3>
            <p className="text-gray-600">End-to-end encrypted video calls</p>
          </div>

          <div className="text-center">
            <div className="w-16 h-16 rounded-full bg-[#34D399] flex items-center justify-center mx-auto mb-4">
              <MessageSquare className="h-8 w-8 text-white" />
            </div>
            <h3 className="text-xl font-bold text-gray-900 mb-2">AI-Powered Interpretation</h3>
            <p className="text-gray-600">Real-time sign language translation</p>
          </div>

          <div className="text-center">
            <div className="w-16 h-16 rounded-full bg-[#60A5FA] flex items-center justify-center mx-auto mb-4">
              <Globe className="h-8 w-8 text-white" />
            </div>
            <h3 className="text-xl font-bold text-gray-900 mb-2">Global Access</h3>
            <p className="text-gray-600">Connect from anywhere, anytime</p>
          </div>
        </div>
      </main>

      {/* MODALS */}
      <Suspense fallback={null}>
        {isCreateModalOpen && (
          <CreateMeetingModal isOpen={isCreateModalOpen} onClose={closeCreateModal} onSuccess={() => {}} />
        )}
        {isSettingsModalOpen && <SettingsModal isOpen={isSettingsModalOpen} onClose={closeSettingsModal} />}
      </Suspense>

    </div>
  );
};

export default DashboardPage;
