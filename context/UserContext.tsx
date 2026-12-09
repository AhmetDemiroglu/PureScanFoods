import React, { createContext, useContext, useState, useEffect } from 'react';
import { useAuth } from './AuthContext';
import {
    getFamilyMembersFromDB,
    addFamilyMemberToDB,
    deleteFamilyMemberFromDB,
    updateFamilyMemberInDB,
    FamilyMember as FirestoreMember
} from '../lib/firestore';
import { Alert } from 'react-native';
import { DietType } from '../lib/diets';
import { AllergenType } from '../lib/allergens';
import { LifeStageType } from '../lib/lifestages';
import { updateUserPreferences } from '../lib/firestore';
import { legacyColorFor, randomAvatarId } from '../lib/avatars';
import i18n from '../lib/i18n';

// --- TİPLER ---
export type FamilyRole = "spouse" | "child" | "mother" | "father" | "sibling" | "friend" | "other" | "self";

export interface FamilyMember extends Omit<FirestoreMember, 'diet' | 'allergens' | 'lifeStage'> {
    diet: DietType | null;
    allergens: AllergenType[];
    lifeStage: LifeStageType | null;
}

export interface ProfileData {
    diet: DietType | null;
    allergens: AllergenType[];
    dietaryPreferences: string[];
    lifeStage: LifeStageType | null;
}

export interface UserContextType {
    familyMembers: FamilyMember[];
    profilesData: Record<string, ProfileData>;
    activeProfileId: string;
    setActiveProfileId: (id: string) => void;

    addFamilyMember: (name: string, role: FamilyRole, lifeStage?: LifeStageType | null, avatar?: { avatarId?: string | null; avatarTone?: string | null }) => Promise<void>;
    deleteFamilyMember: (id: string) => Promise<void>;
    updateMemberInfo: (id: string, updates: Partial<FamilyMember>) => Promise<void>;
    updateProfileData: (id: string, field: keyof ProfileData, value: any) => Promise<void>;

    getActiveProfile: () => FamilyMember | undefined;
    getActiveData: () => ProfileData;

    isLoading: boolean;
}

const UserContext = createContext<UserContextType>({} as UserContextType);


// Profil resimleri lib/avatars.ts ve components/ui/Avatar.tsx içindedir. Eski "renk + simge" listeleri
// kaldırıldı; avatarIcon ve color alanları yalnız mağazadaki eski sürümler için yazılmaya devam eder.
const LEGACY_ICON = "account";

export const UserProvider = ({ children }: { children: React.ReactNode }) => {
    const { user, userProfile } = useAuth();

    const [familyMembers, setFamilyMembers] = useState<FamilyMember[]>([]);
    const [activeProfileId, setActiveProfileId] = useState<string>('main_user');
    const [isLoading, setIsLoading] = useState(true);

    const profilesData: Record<string, ProfileData> = {};
    familyMembers.forEach(m => {
        profilesData[m.id] = {
            diet: m.diet,
            allergens: m.allergens || [],
            lifeStage: m.lifeStage || null,
            dietaryPreferences: []
        };
    });

    // 1. VERİLERİ ÇEKME (FETCH)
    const fetchFamily = async () => {
        if (!user) {
            setFamilyMembers([]);
            return;
        }

        setIsLoading(true);
        try {
            // A) Ana Kullanıcıyı (Kendisi) Oluştur
            const mainUser: FamilyMember = {
                id: 'main_user',
                name: userProfile?.displayName || user?.displayName || userProfile?.email?.split('@')[0] || "Ben",
                role: 'self',
                avatarIcon: userProfile?.avatarIcon || LEGACY_ICON,
                color: userProfile?.color || legacyColorFor(userProfile?.avatarId, userProfile?.avatarTone),
                avatarId: userProfile?.avatarId ?? null,
                avatarTone: userProfile?.avatarTone ?? null,
                diet: (userProfile?.dietaryPreferences?.[0] as DietType) || null,
                allergens: (userProfile?.allergens as AllergenType[]) || [],
                // Ana kullanıcının yaşam evresi profilde saklanır (eskiden her zaman ADULT'tı).
                lifeStage: ((userProfile as any)?.lifeStage as LifeStageType) || 'ADULT',
                createdAt: userProfile?.createdAt
            };

            // B) Alt Üyeler
            const subMembersDocs = await getFamilyMembersFromDB(user.uid);
            const subMembers: FamilyMember[] = subMembersDocs.map(m => ({
                ...m,
                diet: (m.diet as DietType) || null,
                allergens: (m.allergens as AllergenType[]) || [],
                lifeStage: (m.lifeStage as LifeStageType) || null
            }));

            // C) Birleştir
            setFamilyMembers([mainUser, ...subMembers]);

        } catch (error) {
            console.error("Aile üyeleri çekilemedi:", error);
            Alert.alert(i18n.t("settings.error"), i18n.t("errors.generic"));
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchFamily();
    }, [user, userProfile]);

    // 2. EKLEME (ADD)
    const addFamilyMember = async (
        name: string,
        role: FamilyRole,
        lifeStage?: LifeStageType | null,
        avatar?: { avatarId?: string | null; avatarTone?: string | null },
    ) => {
        if (!user) return;

        try {
            // Karakter verilmediyse ailede kullanılmayan biri atanır.
            const avatarId = avatar?.avatarId || randomAvatarId(familyMembers.map(m => m.avatarId));
            const avatarTone = avatar?.avatarTone ?? null;

            const newMemberData = {
                name,
                role,
                avatarIcon: LEGACY_ICON,
                color: legacyColorFor(avatarId, avatarTone),
                avatarId,
                avatarTone,
                diet: null,
                allergens: [],
                lifeStage: lifeStage || null
            };

            await addFamilyMemberToDB(user.uid, newMemberData);
            await fetchFamily();

        } catch (error) {
            console.error("Üye eklenemedi:", error);
            Alert.alert(i18n.t("settings.error"), i18n.t("errors.generic"));
        }
    };

    // 3. SİLME (DELETE)
    const deleteFamilyMember = async (id: string) => {
        if (!user || id === 'main_user') return;
        try {
            await deleteFamilyMemberFromDB(user.uid, id);
            if (activeProfileId === id) setActiveProfileId('main_user');
            setFamilyMembers(prev => prev.filter(m => m.id !== id));
        } catch (error) {
            console.error("Üye silinemedi:", error);
            Alert.alert(i18n.t("settings.error"), i18n.t("errors.generic"));
        }
    };

    // 4. GÜNCELLEME (UPDATE)
    const updateMemberInfo = async (id: string, updates: Partial<FamilyMember>) => {
        if (!user) return;

        try {
            setFamilyMembers(prev => prev.map(m => m.id === id ? { ...m, ...updates } : m));

            if (id === 'main_user') {
                const profileUpdates: any = {};

                if (updates.diet !== undefined) {
                    profileUpdates.dietaryPreferences = updates.diet ? [updates.diet] : [];
                }
                if (updates.allergens !== undefined) {
                    profileUpdates.allergens = updates.allergens;
                }
                if (updates.lifeStage !== undefined) {
                    profileUpdates.lifeStage = updates.lifeStage || 'ADULT';
                }
                if (updates.name) profileUpdates.displayName = updates.name;
                if (updates.avatarIcon) profileUpdates.avatarIcon = updates.avatarIcon;
                if (updates.color) profileUpdates.color = updates.color;
                if (updates.avatarId !== undefined) profileUpdates.avatarId = updates.avatarId;
                if (updates.avatarTone !== undefined) profileUpdates.avatarTone = updates.avatarTone;

                if (Object.keys(profileUpdates).length > 0) {
                    await updateUserPreferences(user.uid, profileUpdates);
                }

            } else {
                await updateFamilyMemberInDB(user.uid, id, updates as any);
            }

        } catch (error) {
            console.error("Güncelleme hatası:", error);
        }
    };

    // 5. DATA GÜNCELLEME
    const updateProfileData = async (id: string, field: keyof ProfileData, value: any) => {
        if (!user) return;
        const updates: any = {};
        if (field === 'diet') updates.diet = value;
        if (field === 'allergens') updates.allergens = value;
        await updateMemberInfo(id, updates);
    };

    const getActiveProfile = () => familyMembers.find(m => m.id === activeProfileId);

    const getActiveData = () => {
        const profile = getActiveProfile();
        return {
            diet: profile?.diet || null,
            allergens: profile?.allergens || [],
            lifeStage: profile?.lifeStage || null,
            dietaryPreferences: []
        };
    };

    return (
        <UserContext.Provider value={{
            familyMembers,
            profilesData,
            activeProfileId,
            setActiveProfileId,
            addFamilyMember,
            deleteFamilyMember,
            updateMemberInfo,
            updateProfileData,
            getActiveProfile,
            getActiveData,
            isLoading
        }}>
            {children}
        </UserContext.Provider>
    );
};

export const useUser = () => useContext(UserContext);
