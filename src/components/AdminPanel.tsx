import { useState, useEffect } from 'react';
import { appAlert, appConfirm } from '../lib/appDialog';
import { ArrowLeft, Plus, Edit, Trash2, Shield, Sparkles, Eye, EyeOff, ImagePlus, Languages } from 'lucide-react';
import { db } from '../lib/database';
import AdminCaseEditor from './AdminCaseEditor';
import AdminCaseCreator from './AdminCaseCreator';
import AdminTranslations from './AdminTranslations';
import CaseThumb from './CaseThumb';
import { uploadCaseImage, checkImageFile } from '../lib/caseImages';
import type { Case, CaseType, Difficulty } from '../types';

interface AdminPanelProps {
  onBack: () => void;
}

export default function AdminPanel({ onBack }: AdminPanelProps) {
  const [presetCases, setPresetCases] = useState<Case[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploadingFor, setUploadingFor] = useState<string | null>(null);
  const [editingCase, setEditingCase] = useState<Case | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showEditor, setShowEditor] = useState(false);
  const [showCreator, setShowCreator] = useState(false);
  const [showTranslations, setShowTranslations] = useState(false);
  const [creatorCaseId, setCreatorCaseId] = useState<string | undefined>(undefined);
  const [editingCaseId, setEditingCaseId] = useState<string>('');

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    case_type: 'burglary' as CaseType,
    difficulty: 'medium' as Difficulty
  });

  useEffect(() => {
    loadPresetCases();
  }, []);

  const loadPresetCases = async () => {
    try {
      setLoading(true);
      const cases = await db.cases.getPresetCases({ fresh: true, includeDrafts: true });
      setPresetCases(cases);
    } catch (error) {
      console.error('Failed to load preset cases:', error);
    } finally {
      setLoading(false);
    }
  };

  const uploadThumbnail = async (caseItem: Case, file: File | undefined) => {
    if (!file) return;
    const problem = checkImageFile(file);
    if (problem) { await appAlert(problem); return; }
    try {
      setUploadingFor(caseItem.id);
      const url = await uploadCaseImage(file, `thumbnails/${caseItem.id}`);
      await db.cases.updateCase(caseItem.id, { image_url: url, updated_at: new Date().toISOString() });
      await loadPresetCases();
    } catch (error) {
      console.error('Failed to upload thumbnail:', error);
      await appAlert('Could not upload the thumbnail. Check that you are signed in as an admin and try again.');
    } finally {
      setUploadingFor(null);
    }
  };

  const toggleDraft = async (caseItem: Case) => {
    try {
      await db.cases.updateCase(caseItem.id, { status: caseItem.status === 'draft' ? 'published' : 'draft' });
      await loadPresetCases();
    } catch (error) {
      console.error('Failed to change case status:', error);
      await appAlert('Could not change the case status.');
    }
  };

  const handleSubmit = async () => {
    try {
      if (editingCase) {
        await db.cases.updateCase(editingCase.id, {
          ...formData,
          updated_at: new Date().toISOString()
        });
      } else {
        await db.cases.createCase({
          ...formData,
          is_preset: true
        });
      }

      await loadPresetCases();
      resetForm();
    } catch (error) {
      console.error('Failed to save case:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      void appAlert({ title: "COULDN'T SAVE THE CASE", message: `${errorMessage}\n\nNote: Admin features may require service role access. Regular users can only manage custom cases.`, tone: 'error' });
    }
  };

  const handleEdit = (caseItem: Case) => {
    setEditingCaseId(caseItem.id);
    setShowEditor(true);
  };

  const handleDelete = async (caseId: string) => {
    if (!(await appConfirm({ title: 'DELETE THIS CASE?', message: 'This preset case will be permanently removed.', confirmLabel: 'DELETE', cancelLabel: 'KEEP IT', tone: 'danger' }))) return;

    try {
      await db.cases.deleteCase(caseId);
      await loadPresetCases();
    } catch (error) {
      console.error('Failed to delete case:', error);
      void appAlert({ title: "COULDN'T DELETE THE CASE", message: 'Please try again.', tone: 'error' });
    }
  };

  const resetForm = () => {
    setFormData({
      title: '',
      description: '',
      case_type: 'burglary',
      difficulty: 'medium'
    });
    setEditingCase(null);
    setShowForm(false);
  };

  if (showTranslations) {
    return <AdminTranslations onBack={() => setShowTranslations(false)} />;
  }

  if (showCreator) {
    return <AdminCaseCreator key={creatorCaseId ?? 'new'} existingCaseId={creatorCaseId} onBack={() => { setShowCreator(false); setCreatorCaseId(undefined); loadPresetCases(); }} />;
  }

  if (showEditor && editingCaseId) {
    return <AdminCaseEditor caseId={editingCaseId} onBack={() => {
      setShowEditor(false);
      setEditingCaseId('');
      loadPresetCases();
    }} />;
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 p-6">
      <div className="max-w-6xl mx-auto">
        <button
          onClick={onBack}
          className="flex items-center gap-2 text-slate-400 hover:text-white mb-6 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Cases
        </button>

        <div className="flex items-center gap-4 mb-8">
          <div className="flex items-center justify-center w-12 h-12 bg-amber-600 rounded-full">
            <Shield className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-3xl font-bold text-white">Admin Panel</h1>
            <p className="text-slate-400 text-sm">Manage preset cases</p>
          </div>
        </div>

        <div className="bg-slate-800 rounded-lg border border-slate-700 overflow-hidden">
          <div className="border-b border-slate-700 px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-semibold text-white">Preset Cases</h2>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              onClick={() => setShowTranslations(true)}
              className="flex flex-1 sm:flex-none items-center justify-center gap-2 px-4 py-2 bg-slate-600 hover:bg-slate-500 text-white rounded-lg transition-colors"
            >
              <Languages className="w-4 h-4" />
              Translations
            </button>
            <button
              onClick={() => { setCreatorCaseId(undefined); setShowCreator(true); }}
              className="flex flex-1 sm:flex-none items-center justify-center gap-2 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg transition-colors"
            >
              <Sparkles className="w-4 h-4" />
              AI Case Creator
            </button>
            <button
              onClick={() => setShowForm(!showForm)}
              className="flex flex-1 sm:flex-none items-center justify-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
            >
              <Plus className="w-4 h-4" />
              {showForm ? 'Cancel' : 'Add New Case'}
            </button>
            </div>
          </div>

          {showForm && (
            <div className="border-b border-slate-700 p-6 bg-slate-750">
              <h3 className="text-lg font-semibold text-white mb-4">
                {editingCase ? 'Edit Case' : 'Create New Case'}
              </h3>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-2">
                    Case Title
                  </label>
                  <input
                    type="text"
                    value={formData.title}
                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                    placeholder="The State vs. John Doe"
                    className="w-full px-4 py-2 bg-slate-700 border border-slate-600 rounded-lg text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-slate-300 mb-2">
                      Case Type
                    </label>
                    <select
                      value={formData.case_type}
                      onChange={(e) => setFormData({ ...formData, case_type: e.target.value as CaseType })}
                      className="w-full px-4 py-2 bg-slate-700 border border-slate-600 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="burglary">Burglary</option>
                      <option value="fraud">Fraud</option>
                      <option value="assault">Assault</option>
                      <option value="murder">Murder</option>
                      <option value="theft">Theft</option>
                      <option value="other">Other</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-300 mb-2">
                      Difficulty
                    </label>
                    <select
                      value={formData.difficulty}
                      onChange={(e) => setFormData({ ...formData, difficulty: e.target.value as Difficulty })}
                      className="w-full px-4 py-2 bg-slate-700 border border-slate-600 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="easy">Easy</option>
                      <option value="medium">Medium</option>
                      <option value="hard">Hard</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-2">
                    Description
                  </label>
                  <textarea
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    placeholder="Provide a detailed description of the case..."
                    rows={4}
                    className="w-full px-4 py-2 bg-slate-700 border border-slate-600 rounded-lg text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="flex gap-3">
                  <button
                    onClick={handleSubmit}
                    disabled={!formData.title || !formData.description}
                    className="px-6 py-2 bg-green-600 hover:bg-green-700 disabled:bg-slate-700 disabled:text-slate-500 text-white rounded-lg font-medium transition-colors"
                  >
                    {editingCase ? 'Update Case' : 'Create Case'}
                  </button>
                  <button
                    onClick={resetForm}
                    className="px-6 py-2 bg-slate-700 hover:bg-slate-600 text-white rounded-lg font-medium transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="p-6">
            {loading ? (
              <div className="text-center py-12 text-slate-400">Loading...</div>
            ) : presetCases.length === 0 ? (
              <div className="text-center py-12 text-slate-400">
                No preset cases yet. Create one to get started.
              </div>
            ) : (
              <div className="space-y-4">
                {presetCases.map((caseItem) => (
                  <div
                    key={caseItem.id}
                    className="bg-slate-750 rounded-lg p-4 border border-slate-600"
                  >
                    <div className="flex items-start justify-between">
                      <CaseThumb src={caseItem.image_url} className="me-3" />
                      <div className="flex-1">
                        <h3 className="text-lg font-semibold text-white mb-1">
                          {caseItem.title}
                        </h3>
                        <p className="text-sm text-slate-400 capitalize mb-2">
                          {caseItem.case_type}
                        </p>
                        <p className="text-slate-300 text-sm line-clamp-2">
                          {caseItem.description}
                        </p>
                        <div className="flex items-center gap-2 mt-3">
                          <span className={`text-xs px-2 py-1 rounded font-medium ${caseItem.status === 'draft' ? 'text-amber-300 bg-amber-500/15' : 'text-green-400 bg-green-500/10'}`}>
                            {caseItem.status === 'draft' ? 'draft (hidden)' : 'published'}
                          </span>
                          {caseItem.difficulty && (
                            <span className="text-xs px-2 py-1 rounded font-medium text-blue-400 bg-blue-500/10">
                              {caseItem.difficulty}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex gap-2 ms-4">
                        <label
                          title="Upload thumbnail"
                          className={`p-2 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer ${uploadingFor === caseItem.id ? 'opacity-50 pointer-events-none' : ''}`}
                        >
                          <ImagePlus className="w-4 h-4" />
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/gif"
                            className="hidden"
                            data-testid={`thumb-upload-${caseItem.id}`}
                            onChange={(e) => { void uploadThumbnail(caseItem, e.target.files?.[0]); e.target.value = ''; }}
                          />
                        </label>
                        <button
                          onClick={() => toggleDraft(caseItem)}
                          title={caseItem.status === 'draft' ? 'Publish (show to players)' : 'Set to draft (hide from players)'}
                          className="p-2 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
                        >
                          {caseItem.status === 'draft' ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                        </button>
                        <button
                          onClick={() => { setCreatorCaseId(caseItem.id); setShowCreator(true); }}
                          title="Improve with AI"
                          className="p-2 text-amber-400 hover:text-amber-300 hover:bg-amber-500/10 rounded-lg transition-colors"
                        >
                          <Sparkles className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleEdit(caseItem)}
                          className="p-2 text-blue-400 hover:text-blue-300 hover:bg-blue-500/10 rounded-lg transition-colors"
                        >
                          <Edit className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDelete(caseItem.id)}
                          className="p-2 text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded-lg transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="mt-6 bg-amber-500/10 border border-amber-500/30 rounded-lg p-4">
          <div className="flex items-start gap-3">
            <Shield className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
            <div>
              <h4 className="text-sm font-semibold text-amber-400 mb-1">Admin Note</h4>
              <p className="text-sm text-amber-200/80">
                Cases created here will be available to all users as preset cases. After creating a case,
                you can add evidence and witnesses by editing the case details.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
