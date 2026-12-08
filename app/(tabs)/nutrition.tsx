import React, { useState } from "react";
import { View, StyleSheet, ScrollView, TouchableOpacity, Modal, Switch, FlatList, TextInput, StatusBar, Pressable, LayoutAnimation, Platform, UIManager, PanResponder, Animated, Dimensions } from "react-native";
import { Text } from "../../components/ui/AppText";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { AppColors } from "../../constants/colors";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import {
  getAllDietTypes,
  getDietDefinition,
  DIET_DEFINITIONS
} from "../../lib/diets";
import {
  getAllLifeStageTypes,
  getLifeStageDefinition,
  LIFESTAGE_DEFINITIONS,
  LifeStageType
} from "../../lib/lifestages";
import {
  getAllAllergenTypes,
  AllergenType,
  getAllergenDefinition,
  ALLERGEN_DEFINITIONS
} from "../../lib/allergens";
import {
  useUser,
  FamilyRole,
  AVATAR_COLORS,
  AVATAR_ICONS,
  AVATAR_COLOR_CATEGORIES,
  AVATAR_ICON_CATEGORIES
} from "../../context/UserContext";
import * as Haptics from "expo-haptics";
import { useAuth } from "../../context/AuthContext";
import LimitWarningModal from "../../components/ui/LimitWarningModal";
import { useShell } from "../../context/ShellContext";
import * as haptics from "../../lib/haptics";
import { useIsFocused } from "@react-navigation/native";
import { useTour, useTourReplay, useTourScroll, useTourTarget } from "../../components/tour/TourContext";
import { NUTRITION_TOUR } from "../../components/tour/tours";
import PaywallModal from "../../components/ui/PaywallModal";
import { useTheme } from "../../context/ThemeContext";
import { FONT_SCALE_CAP, Radii, shadow } from "../../constants/design";
import PageHeader from "../../components/ui/PageHeader";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";

const getSafeIcon = (iconName: string): any => iconName === "person" ? "account" : iconName;

if (Platform.OS === 'android' && !(global as any).nativeFabricUIManager) {
  if (UIManager.setLayoutAnimationEnabledExperimental) {
    UIManager.setLayoutAnimationEnabledExperimental(true);
  }
}

type AvatarIconName = keyof typeof MaterialCommunityIcons.glyphMap;

export default function NutritionScreen() {
  // isPremium: AuthContext'in birleşik değeri (profil + RevenueCat), ayarlarla aynı kaynak.
  const { userProfile, user, usageStats, isPremium } = useAuth();
  const router = useRouter();
  // Alt bar içeriğin üstünde yüzer: son kart barın altında kalmasın.
  const tabBarHeight = useBottomTabBarHeight();
  const { t, i18n } = useTranslation();
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const isTr = i18n.language === "tr";
  const isEs = i18n.language?.startsWith("es");
  const insets = useSafeAreaInsets();

  // --- ANIMATED PAN RESPONDER ---
  const panY = React.useRef(new Animated.Value(0)).current;

  const panResponder = React.useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, gestureState) => {
        return gestureState.dy > 5;
      },
      onPanResponderMove: (_, gestureState) => {
        if (gestureState.dy > 0) {
          panY.setValue(gestureState.dy);
        }
      },
      onPanResponderRelease: (_, gestureState) => {
        if (gestureState.dy > 120 || gestureState.vy > 0.6) {
          // Direkt kapat - animation yok
          setShowFamilyModal(false);
          setShowDietModal(false);
          setShowAllergenModal(false);
          setShowAvatarModal(false);
        } else {
          Animated.spring(panY, {
            toValue: 0,
            bounciness: 4,
            useNativeDriver: true,
          }).start();
        }
      },
    })
  ).current;

  const {
    familyMembers,
    activeProfileId,
    setActiveProfileId,
    addFamilyMember: contextAddMember,
    updateProfileData: contextUpdateData,
    deleteFamilyMember: contextDeleteMember,
    updateMemberInfo,
    getActiveProfile,
    getActiveData
  } = useUser();

  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [isEditingProfile, setIsEditingProfile] = useState(false);

  const mainUserRef = familyMembers.find(m => m.id === "main_user");

  React.useEffect(() => {
    if (isEditingProfile) return;
    if (user?.displayName && mainUserRef && user?.email) {
      const currentName = mainUserRef.name || "";
      const emailPrefix = user.email.split('@')[0];

      const isInvalid =
        !currentName.trim() ||
        currentName === emailPrefix ||
        currentName.includes('@');

      if (isInvalid) {
        updateMemberInfo("main_user", { name: user.displayName });
      }
    }
  }, [user?.displayName, mainUserRef?.name, user?.email, isEditingProfile]);

  const [tempName, setTempName] = useState("");
  const [tempRole, setTempRole] = useState<FamilyRole>("child");
  const [tempColor, setTempColor] = useState(colors.primary);
  const [tempIcon, setTempIcon] = useState<string>("account");
  const [tempLifeStage, setTempLifeStage] = useState<LifeStageType>("ADULT");

  const [isDietExpanded, setIsDietExpanded] = useState(false);

  const [avatarTab, setAvatarTab] = useState<'colors' | 'icons'>('colors');
  const [colorCategory, setColorCategory] = useState<string>('blue');
  const [iconCategory, setIconCategory] = useState<string>('animals');

  // Modallar UI State
  const [showFamilyModal, setShowFamilyModal] = useState(false);
  const [showDietModal, setShowDietModal] = useState(false);
  const [showAllergenModal, setShowAllergenModal] = useState(false);
  const [showAvatarModal, setShowAvatarModal] = useState(false);

  // Form State (temporary)
  const [newMemberName, setNewMemberName] = useState("");
  const [newMemberRole, setNewMemberRole] = useState<FamilyRole>("child");
  const [editingAvatarId, setEditingAvatarId] = useState<string | null>(null);

  // Limit Warning Modal State
  const [showLimitModal, setShowLimitModal] = useState(false);
  const [showPaywall, setShowPaywall] = useState(false);
  const { openSidebar } = useShell();

  // Karşılama ekranı yok: ilk girişte ipuçları (vurgulamalı tur) kendiliğinden açılır, info simgesi yeniden açar.
  const tourScroll = useTourScroll("nutrition");
  const profileTarget = useTourTarget("nutrition.profile");
  const familyTarget = useTourTarget("nutrition.family");
  const dietTarget = useTourTarget("nutrition.diet");
  const allergensTarget = useTourTarget("nutrition.allergens");
  const isFocused = useIsFocused();
  useTour("nutrition", NUTRITION_TOUR, { ready: isFocused && !showFamilyModal && !showDietModal && !showAllergenModal && !showAvatarModal && !showLimitModal && !showPaywall });
  const replayTour = useTourReplay("nutrition", NUTRITION_TOUR);

  React.useEffect(() => {
    if (showFamilyModal || showDietModal || showAllergenModal || showAvatarModal) {
      panY.stopAnimation();
      panY.setValue(0);
    }
  }, [showFamilyModal, showDietModal, showAllergenModal, showAvatarModal]);

  // --- HELPERS ---
  const activeData = getActiveData();
  const selectedDiet = activeData.diet;
  const userAllergens = activeData.allergens;

  // --- AVATAR HELPERS ---
  const getFilteredColors = () => {
    return AVATAR_COLOR_CATEGORIES[colorCategory as keyof typeof AVATAR_COLOR_CATEGORIES]?.colors || [];
  };

  const getFilteredIcons = () => {
    return AVATAR_ICON_CATEGORIES[iconCategory]?.icons || [];
  };

  const openAddModal = () => {
    if (!isPremium && familyMembers.length >= 2) {
      setShowLimitModal(true);
      return;
    }
    setEditingMemberId(null);
    setTempName("");
    setTempRole("child");
    setTempColor(AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)]);
    setTempIcon("account");
    setTempLifeStage("CHILD_3_12");
    setShowFamilyModal(true);
  };

  const openEditModal = (member: any) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setEditingMemberId(member.id);
    setTempName(member.name);
    setTempRole(member.role);
    setTempColor(member.color);
    setTempIcon(member.avatarIcon);
    setTempLifeStage(member.lifeStage || "ADULT");
    setShowFamilyModal(true);
  };

  const handleMemberPress = (member: any) => {
    setActiveProfileId(member.id);
  };

  const handleMemberLongPress = (member: any) => {
    openEditModal(member);
  };

  const handleSaveMember = () => {
    if (!tempName.trim()) return;

    if (editingMemberId) {
      updateMemberInfo(editingMemberId, {
        name: tempName,
        role: tempRole,
        color: tempColor,
        avatarIcon: tempIcon,
        lifeStage: tempLifeStage
      });
    } else {
      contextAddMember(tempName, tempRole, tempIcon, tempColor, tempLifeStage);
    }

    setShowFamilyModal(false);
  };

  const handleDeleteMember = () => {
    if (editingMemberId) {
      contextDeleteMember(editingMemberId);
      setShowFamilyModal(false);
    }
  };

  const openAvatarSelectorForEdit = () => {
    setShowFamilyModal(false);

    if (editingMemberId) {
      setEditingAvatarId(editingMemberId);
      setShowAvatarModal(true);
    } else {
      return;
    }
  };

  const handleColorSelect = (color: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (editingAvatarId) {
      const activeMember = familyMembers.find(m => m.id === editingAvatarId);
      updateMemberAvatar(editingAvatarId, color, activeMember?.avatarIcon || "account");
    }
  };

  const handleIconSelect = (icon: AvatarIconName) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (editingAvatarId) {
      const activeMember = familyMembers.find(m => m.id === editingAvatarId);
      updateMemberAvatar(editingAvatarId, activeMember?.color || colors.primary, icon);
    }
  };

  const randomizeAvatar = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    if (editingAvatarId) {
      const randomColor = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
      const randomIcon = AVATAR_ICONS[Math.floor(Math.random() * AVATAR_ICONS.length)];
      updateMemberAvatar(editingAvatarId, randomColor, randomIcon);
    }
  };

  // --- HANDLERS ---
  const handleNameChange = (text: string) => {
    updateMemberInfo("main_user", { name: text });
  };

  const updateMemberAvatar = (id: string, color: string, icon: any) => {
    updateMemberInfo(id, { color, avatarIcon: icon });
  };

  const openAvatarSelector = (id: string) => {
    setEditingAvatarId(id);
    setShowAvatarModal(true);
  };

  const addFamilyMember = () => {
    if (!newMemberName.trim()) return;
    // Call context updater (color/icon logic handled in context)
    contextAddMember(newMemberName, newMemberRole);

    setNewMemberName("");
    setNewMemberRole("child");
    setShowFamilyModal(false);
  };

  const toggleAllergenSelection = (type: AllergenType) => {
    const current = activeData.allergens;
    const updated = current.includes(type) ? current.filter(a => a !== type) : [...current, type];
    contextUpdateData(activeProfileId, "allergens", updated);
  };

  // --- RENDERERS ---
  /** Boş durum kartı: turuncu tonlu simge dairesi, tek satır metin, başlıktaki düğmeyle aynı işi yapan küçük eylem. */
  const renderEmptyCard = (icon: React.ComponentProps<typeof Ionicons>["name"], text: string, actionLabel: string, onAction: () => void) => (
    <View style={styles.emptyCard}>
      <View style={styles.emptyIcon}>
        <Ionicons name={icon} size={20} color={colors.primary} />
      </View>
      <View style={styles.emptyBody}>
        <Text style={styles.emptyText} numberOfLines={2}>{text}</Text>
        <TouchableOpacity onPress={onAction} style={styles.emptyAction} activeOpacity={0.75} hitSlop={8}>
          <Text style={styles.emptyActionText} numberOfLines={1}>{actionLabel}</Text>
          <Ionicons name="arrow-forward" size={13} color={colors.primary} />
        </TouchableOpacity>
      </View>
    </View>
  );

  const renderDietCard = () => {
    if (!selectedDiet) return renderEmptyCard(
      "restaurant-outline",
      t("nutrition.noDiet"),
      t("nutrition.chooseDiet", { defaultValue: "Choose a diet" }),
      () => setShowDietModal(true)
    );

    const def = getDietDefinition(selectedDiet);
    // Guard: do not render if definition is missing
    if (!def) return null;

    return (
      <TouchableOpacity
        style={styles.novaCard}
        activeOpacity={0.9}
        onPress={() => {
          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
          setIsDietExpanded(!isDietExpanded);
        }}
      >
        <View style={styles.novaHeader}>
          <View style={styles.novaGroupBadge}>
            <Ionicons name="leaf" size={19} color={colors.primary} />
          </View>
          <View style={styles.novaTitleArea}>
            <Text style={styles.novaTitle}>{isTr ? def.nameTr : isEs ? def.nameEs : def.name}</Text>
            <Text style={styles.novaShortDesc} numberOfLines={1}>
              {isTr ? def.descriptionTr : isEs ? def.descriptionEs : def.description}
            </Text>
          </View>
          <Ionicons name={isDietExpanded ? "chevron-up" : "chevron-down"} size={20} color={colors.gray[400]} />
        </View>

        {isDietExpanded && (
          <View style={styles.novaExpandedContent}>
            <Text style={styles.novaDescription}>{isTr ? def.descriptionTr : isEs ? def.descriptionEs : def.description}</Text>

            <View style={styles.aiInfoBox}>
              <View style={styles.aiHeader}>
                <Ionicons name="scan-circle" size={18} color={colors.secondary} />
                <Text style={styles.aiTitle}>{isTr ? "Analiz Kapsamı" : isEs ? "Alcance del análisis" : "Analysis Scope"}</Text>
              </View>
              <Text style={styles.aiText}>
                {isTr ? def.aiExplanationTr : isEs ? def.aiExplanationEs : def.aiExplanation}
              </Text>
            </View>

            {def.severity === "strict" && (
              <View style={styles.tipRow}>
                <Ionicons name="alert-circle" size={16} color="#B91C1C" />
                <Text style={[styles.tipText, { color: "#B91C1C", fontWeight: '700' }]}>
                  {t("nutrition.strict")}
                </Text>
              </View>
            )}
          </View>
        )}
      </TouchableOpacity>
    );
  };

  const renderAllergenList = () => {
    if (userAllergens.length === 0) return renderEmptyCard(
      "shield-checkmark-outline",
      t("nutrition.noAllergen"),
      t("nutrition.addAllergen", { defaultValue: "Add allergens" }),
      () => setShowAllergenModal(true)
    );

    // Tek kart, satırlar arasında ince çizgi (gruplu liste).
    const defs = userAllergens
      .map((type) => ({ type, def: getAllergenDefinition(type) }))
      .filter((x) => !!x.def);

    return (
      <View style={styles.groupCard}>
        {defs.map(({ type, def }, index) => (
          <View key={type} style={[styles.allergenRow, index < defs.length - 1 && styles.allergenRowDivider]}>
            <View style={styles.allergenBadge}>
              <Ionicons name="warning" size={17} color={colors.error} />
            </View>
            <View style={styles.novaTitleArea}>
              <Text style={styles.novaTitle}>{isTr ? def!.nameTr : isEs ? def!.nameEs : def!.name}</Text>
              <Text style={styles.novaShortDesc}>
                {isTr ? def!.descriptionTr : isEs ? def!.descriptionEs : def!.description}
              </Text>
            </View>
          </View>
        ))}
      </View>
    );
  };

  return (
    <View style={styles.container}>

      {/* --- HEADER (ortak PageHeader) --- */}
      <PageHeader
        title={t("navigation.nutrition")}
        subtitle={t("nutrition.subtitle")}
        onBack={() => router.replace("/")}
        onInfo={replayTour}
        onHistory={openSidebar}
      >
      {/* Profile Card */}
      <View {...profileTarget} style={styles.profileContainer}>
        {(() => {
          const mainUser = familyMembers.find(m => m.id === "main_user") || familyMembers[0];
          return (
            <>
              <TouchableOpacity
                style={[styles.avatarBox, { backgroundColor: mainUser?.color }]}
                onPress={() => openAvatarSelector(mainUser.id)}
              >
                <MaterialCommunityIcons name={(mainUser?.avatarIcon as AvatarIconName) || "account"} size={24} color="#FFF" />

                {/* Show star badge only for Premium */}
                {isPremium && (
                  <View style={styles.premiumBadge}>
                    <Ionicons name="star" size={10} color="#FFF" />
                  </View>
                )}
              </TouchableOpacity>

              <View style={{ flex: 1, justifyContent: 'center' }}>
                <TouchableOpacity onPress={() => openEditModal(mainUser)} style={styles.nameRow}>
                  <Text style={styles.profileName}>{mainUser?.name}</Text>
                  <Ionicons name="pencil" size={14} color="rgba(255,255,255,0.7)" />
                </TouchableOpacity>
                {/* Membership label */}
                <Text style={styles.profileRole}>
                  {isPremium ? t("nutrition.premium_member") : t("nutrition.standard_member")}
                </Text>
              </View>
            </>
          );
        })()}
      </View>
      </PageHeader>

      {/* --- CONTENT --- */}
      <ScrollView
        {...tourScroll}
        style={styles.scrollContainer}
        contentContainerStyle={{ paddingBottom: tabBarHeight + 24 }}
        showsVerticalScrollIndicator={false}
      >

        {/* FAMILY PROFILES */}
        <View {...familyTarget} style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text variant="display" style={styles.sectionTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {t("nutrition.family.title")}
            </Text>
            <TouchableOpacity onPress={openAddModal} style={styles.actionButton} activeOpacity={0.75}>
              <Ionicons name="add" size={16} color={colors.primary} />
              <Text style={styles.actionButtonText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{t("nutrition.family.add")}</Text>
            </TouchableOpacity>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.memberScroll}
            contentContainerStyle={styles.memberScrollContent}
          >
            {familyMembers.map((member) => {
              const isActive = activeProfileId === member.id;
              return (
                <TouchableOpacity
                  key={member.id}
                  style={[styles.memberCard, isActive && styles.memberCardActive]}
                  onPress={() => handleMemberPress(member)}
                  onLongPress={() => handleMemberLongPress(member)}
                  delayLongPress={400}
                  activeOpacity={0.85}
                >
                  <View style={[styles.memberAvatar, { backgroundColor: member.color }, isActive && styles.memberAvatarActive]}>
                    <MaterialCommunityIcons name={member.avatarIcon as AvatarIconName} size={22} color="#FFF" />
                  </View>
                  <Text style={[styles.memberName, isActive && { color: colors.primary }]} numberOfLines={1}>
                    {member.name}
                  </Text>
                  <Text style={styles.memberRole} numberOfLines={1}>{t(`nutrition.family.roles.${member.role}`)}</Text>
                  {isActive && (
                    <View style={styles.activeIndicator}>
                      <Ionicons name="checkmark" size={10} color="#FFF" />
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
          {familyMembers.length > 1 && (
            <View style={styles.hintRow}>
              <Ionicons name="information-circle-outline" size={14} color={colors.gray[400]} />
              <Text style={styles.hintText}>{t("nutrition.hints.longPressEdit")}</Text>
            </View>
          )}
        </View>

        {/* DIET SECTION */}
        <View {...dietTarget} style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text variant="display" style={styles.sectionTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {t("nutrition.dietTitle")}
            </Text>
            <TouchableOpacity onPress={() => setShowDietModal(true)} style={styles.actionButton} activeOpacity={0.75}>
              <Text style={styles.actionButtonText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{t("nutrition.change")}</Text>
            </TouchableOpacity>
          </View>
          {renderDietCard()}
        </View>

        {/* ALLERGENS SECTION */}
        <View {...allergensTarget} style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text variant="display" style={styles.sectionTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {t("nutrition.allergenTitle")}
            </Text>
            <TouchableOpacity onPress={() => setShowAllergenModal(true)} style={styles.actionButton} activeOpacity={0.75}>
              <Text style={styles.actionButtonText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{t("nutrition.edit")}</Text>
            </TouchableOpacity>
          </View>
          {renderAllergenList()}
        </View>

      </ScrollView>

      {/* --- MODALS --- */}

      {/* 1. FAMILY ADD/EDIT MODAL */}
      <Modal
        visible={showFamilyModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowFamilyModal(false)}
      >
        <View style={styles.modalOverlay}>
          <Pressable style={styles.modalDismiss} onPress={() => setShowFamilyModal(false)} />

          <Animated.View
            style={[
              styles.bottomSheet,
              { maxHeight: '85%' }, // Slightly larger vertical space
              { transform: [{ translateY: panY }] }
            ]}
          >
            {/* HANDLE & HEADER */}
            <View
              {...panResponder.panHandlers}
              style={styles.headerDraggableArea}
            >
              <View style={styles.bottomSheetHandle} />
              <View style={styles.sheetHeaderCompact}>
                <Text style={styles.sheetTitle}>
                  {editingMemberId ? (editingMemberId === 'main_user' ? t("nutrition.profile") : t("nutrition.family.edit")) : t("nutrition.family.add")}
                </Text>
                <TouchableOpacity
                  onPress={() => setShowFamilyModal(false)}
                  style={styles.closeButtonIcon}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} // Larger touch target
                >
                  <Ionicons name="close" size={20} color={colors.gray[500]} />
                </TouchableOpacity>
              </View>
            </View>

            {/* SCROLLABLE FORM CONTENT */}
            <ScrollView
              contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 3, paddingBottom: 3 }}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >

              {/* AVATAR SECTION */}
              <View style={styles.avatarSection}>
                <TouchableOpacity
                  style={styles.avatarEditContainer}
                  onPress={editingMemberId ? openAvatarSelectorForEdit : undefined}
                  activeOpacity={0.8}
                >
                  <View style={[styles.avatarDisplayBig, { backgroundColor: tempColor }]}>
                    <MaterialCommunityIcons name={getSafeIcon(tempIcon) as any} size={40} color="#FFF" />
                  </View>
                  {!!editingMemberId && (
                    <View style={styles.avatarEditBadge}>
                      <Ionicons name="camera" size={12} color="#FFF" />
                    </View>
                  )}
                </TouchableOpacity>
                {!editingMemberId && (
                  <Text style={styles.avatarHintText}>{t("nutrition.family.avatarHint", "Avatar oluşturulduktan sonra düzenlenebilir")}</Text>
                )}
              </View>

              {/* INPUT: NAME */}
              <View style={styles.inputGroup}>
                <Text style={styles.labelSmall}>{t("nutrition.family.inputName")}</Text>
                <View style={styles.inputWrapper}>
                  <Ionicons name="person-outline" size={20} color={colors.gray[400]} style={{ marginLeft: 12 }} />
                  <TextInput
                    maxFontSizeMultiplier={FONT_SCALE_CAP}
                    style={styles.textInputClean}
                    value={tempName}
                    onChangeText={setTempName}
                    placeholder={t("nutrition.family.namePlaceholder", "Örn: Ali")}
                    placeholderTextColor={colors.gray[400]}
                  />
                </View>
              </View>

              {/* SELECTOR: ROLE */}
              {editingMemberId !== 'main_user' && (
                <View style={styles.inputGroup}>
                  <Text style={styles.labelSmall}>{t("nutrition.family.selectRole")}</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingRight: 20 }}>
                    {["spouse", "child", "mother", "father", "sibling", "friend", "other"].map((role) => {
                      const isSelected = tempRole === role;
                      // Basic role icon mapping
                      let iconName = "account-outline";
                      if (role === 'mother') iconName = "face-woman";
                      if (role === 'father') iconName = "face-man";
                      if (role === 'child') iconName = "baby-face-outline";

                      return (
                        <TouchableOpacity
                          key={role}
                          style={[styles.roleCard, isSelected && styles.roleCardActive]}
                          onPress={() => setTempRole(role as FamilyRole)}
                          activeOpacity={0.7}
                        >
                          <MaterialCommunityIcons
                            name={iconName as any}
                            size={20}
                            color={isSelected ? colors.primary : colors.gray[500]}
                          />
                          <Text style={[styles.roleCardText, isSelected && styles.roleCardTextActive]}>
                            {t(`nutrition.family.roles.${role}`, role)}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </View>
              )}

              {/* SELECTOR: LIFE STAGE */}
              <View style={styles.inputGroup}>
                <Text style={styles.labelSmall}>{t("nutrition.family.selectLifeStage", "Yaş & Durum")}</Text>
                <View style={styles.lifeStageGrid}>
                  {getAllLifeStageTypes().map((stage) => {
                    const def = LIFESTAGE_DEFINITIONS[stage];
                    const isSelected = tempLifeStage === stage;
                    const isVulnerable = ['INFANT_0_6', 'INFANT_6_12', 'TODDLER_1_3', 'PREGNANT'].includes(stage);
                    const activeBorder = isVulnerable ? "#F59E0B" : colors.primary;
                    const activeBg = isVulnerable
                      ? (isDark ? "rgba(245, 158, 11, 0.18)" : "#FEF3C7")
                      : (isDark ? "rgba(249, 115, 22, 0.20)" : "#EFF6FF");
                    const activeText = isVulnerable ? "#B45309" : colors.primary;

                    return (
                      <TouchableOpacity
                        key={stage}
                        style={[
                          styles.lifeStageItem,
                          isSelected && { borderColor: activeBorder, backgroundColor: activeBg }
                        ]}
                        onPress={() => setTempLifeStage(stage)}
                        activeOpacity={0.7}
                      >
                        <Text style={[styles.lifeStageText, isSelected && { color: activeText, fontWeight: '700' }]}>
                          {isTr ? def.nameTr : isEs ? def.nameEs : def.name}
                        </Text>
                        {isVulnerable && (
                          <Ionicons name="warning" size={10} color="#F59E0B" style={{ position: 'absolute', top: 4, right: 4 }} />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* Vulnerable Warning Box */}
              {['INFANT_0_6', 'INFANT_6_12', 'TODDLER_1_3', 'PREGNANT'].includes(tempLifeStage) && (
                <View style={styles.warningBox}>
                  <Ionicons name="alert-circle" size={20} color="#B45309" />
                  <Text style={styles.warningText}>
                    {t("nutrition.lifeStageWarning", "Bu yaş grubu için beslenme analizlerinde özel kısıtlamalar dikkate alınacaktır.")}
                  </Text>
                </View>
              )}

            </ScrollView>

            {/* FIXED FOOTER BUTTONS */}
            <SafeAreaView style={[styles.modalFooter]}>
              {!!editingMemberId && editingMemberId !== 'main_user' && (
                <TouchableOpacity
                  style={styles.buttonDelete}
                  onPress={handleDeleteMember}
                >
                  <Ionicons name="trash-outline" size={22} color="#EF4444" />
                </TouchableOpacity>
              )}

              {/* SAVE BUTTON */}
              <TouchableOpacity
                style={[
                  styles.buttonSave,
                  !tempName.trim() && styles.buttonDisabled
                ]}
                onPress={handleSaveMember}
                disabled={!tempName.trim()}
              >
                <Text style={styles.buttonSaveText}>
                  {editingMemberId ? t("nutrition.family.update") : t("nutrition.family.save")}
                </Text>
                <Ionicons name="checkmark" size={20} color="#FFF" />
              </TouchableOpacity>
            </SafeAreaView>

          </Animated.View>
        </View>
      </Modal>

      {/* 2. DIET MODAL */}
      < Modal visible={showDietModal} transparent animationType="fade" onRequestClose={() => setShowDietModal(false)
      }>
        <View style={styles.modalOverlay}>
          <Pressable style={styles.modalDismiss} onPress={() => setShowDietModal(false)} />
          <Animated.View
            style={[
              styles.bottomSheet,
              { paddingBottom: insets.bottom + 20 },
              { transform: [{ translateY: panY }] }
            ]}
          >
            <View {...panResponder.panHandlers} style={{ paddingBottom: 8 }}>
              <View style={styles.bottomSheetHandle} />
            </View>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{t("nutrition.modalDiet")}</Text>
              <TouchableOpacity onPress={() => setShowDietModal(false)} style={styles.closeButton}>
                <Ionicons name="close" size={20} color={colors.gray[500]} />
              </TouchableOpacity>
            </View>
            <FlatList
              data={getAllDietTypes()}
              keyExtractor={(item) => item}
              contentContainerStyle={{ paddingHorizontal: 20 }}
              showsVerticalScrollIndicator={false}
              ListHeaderComponent={selectedDiet ? (
                <TouchableOpacity
                  style={styles.clearDietButton}
                  onPress={() => {
                    contextUpdateData(activeProfileId, "diet", null);
                    setShowDietModal(false);
                  }}
                >
                  <Ionicons name="close-circle-outline" size={20} color={colors.error} />
                  <Text style={styles.clearDietText}>{t("nutrition.clearDiet")}</Text>
                </TouchableOpacity>
              ) : null}
              renderItem={({ item }) => {
                const def = DIET_DEFINITIONS[item];
                const isSelected = selectedDiet === item;
                return (
                  <TouchableOpacity
                    style={[styles.optionItem, isSelected && styles.optionItemSelected]}
                    onPress={() => {
                      contextUpdateData(activeProfileId, "diet", item);
                      setShowDietModal(false);
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.optionTitle, isSelected && { color: colors.primary }]}>{isTr ? def.nameTr : isEs ? def.nameEs : def.name}</Text>
                      <Text style={styles.optionDesc}>{isTr ? def.descriptionTr : isEs ? def.descriptionEs : def.description}</Text>
                    </View>
                    {isSelected && <Ionicons name="checkmark-circle" size={24} color={colors.primary} />}
                  </TouchableOpacity>
                );
              }}
            />
          </Animated.View>
        </View>
      </Modal >

      {/* 3. ALLERGEN MODAL */}
      < Modal visible={showAllergenModal} transparent animationType="fade" onRequestClose={() => setShowAllergenModal(false)
      }>
        <View style={styles.modalOverlay}>
          <Pressable style={styles.modalDismiss} onPress={() => setShowAllergenModal(false)} />
          <Animated.View
            style={[
              styles.bottomSheet,
              { paddingBottom: insets.bottom + 20 },
              { transform: [{ translateY: panY }] }
            ]}
          >
            <View {...panResponder.panHandlers} style={{ paddingBottom: 8 }}>
              <View style={styles.bottomSheetHandle} />
            </View>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{t("nutrition.modalAllergen")}</Text>
              <TouchableOpacity onPress={() => setShowAllergenModal(false)} style={styles.closeButton}>
                <Ionicons name="close" size={20} color={colors.gray[500]} />
              </TouchableOpacity>
            </View>
            <FlatList
              data={getAllAllergenTypes()}
              keyExtractor={(item) => item}
              contentContainerStyle={{ paddingHorizontal: 20 }}
              showsVerticalScrollIndicator={false}
              renderItem={({ item }) => {
                const def = ALLERGEN_DEFINITIONS[item];
                const isSelected = userAllergens.includes(item);
                return (
                  <TouchableOpacity
                    style={[styles.optionItem, isSelected && styles.optionItemSelected]}
                    onPress={() => toggleAllergenSelection(item)}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.optionTitle, isSelected && { color: colors.error }]}>{isTr ? def.nameTr : isEs ? def.nameEs : def.name}</Text>
                      <Text style={styles.optionDesc}>{isTr ? def.descriptionTr : isEs ? def.descriptionEs : def.description}</Text>
                    </View>
                    <Switch value={isSelected} onValueChange={() => toggleAllergenSelection(item)} trackColor={{ false: colors.gray[200], true: colors.error }} />
                  </TouchableOpacity>
                );
              }}
            />
          </Animated.View>
        </View>
      </Modal >

      {/* 4. AVATAR BUILDER MODAL (NEW) */}
      < Modal visible={showAvatarModal} transparent animationType="fade" onRequestClose={() => setShowAvatarModal(false)
      }>
        <View style={styles.modalOverlay}>
          <Pressable style={styles.modalDismiss} onPress={() => setShowAvatarModal(false)} />

          <Animated.View
            style={[
              styles.avatarSheet,
              { paddingBottom: insets.bottom + 12 },
              { transform: [{ translateY: panY }] }
            ]}
          >
            {/* Handle */}
            <View {...panResponder.panHandlers} style={{ paddingBottom: 8 }}>
              <View style={styles.avatarSheetHandle} />
            </View>

            {/* Header with Hero Avatar */}
            {(() => {
              const activeMember = editingAvatarId ? familyMembers.find(m => m.id === editingAvatarId) : null;
              const activeColor = activeMember?.color || colors.primary;
              const activeIcon = (activeMember?.avatarIcon || "account") as AvatarIconName;

              return (
                <>
                  {/* Hero Section */}
                  <View style={styles.avatarHeroSection}>
                    <View style={[styles.avatarHeroCircle, { backgroundColor: activeColor }]}>
                      <MaterialCommunityIcons name={activeIcon} size={44} color="#FFF" />
                    </View>
                    <Text style={styles.avatarHeroName}>{activeMember?.name}</Text>
                    <TouchableOpacity style={styles.randomButton} onPress={randomizeAvatar} activeOpacity={0.7}>
                      <MaterialCommunityIcons name="dice-5" size={16} color={colors.primary} />
                      <Text style={styles.randomButtonText}>{isTr ? "Rastgele" : isEs ? "Aleatorio" : "Random"}</Text>
                    </TouchableOpacity>
                  </View>

                  {/* Segmented Tab */}
                  <View style={styles.segmentedControl}>
                    <TouchableOpacity
                      style={[styles.segmentTab, avatarTab === 'colors' && styles.segmentTabActive]}
                      onPress={() => setAvatarTab('colors')}
                    >
                      <MaterialCommunityIcons
                        name="palette"
                        size={16}
                        color={avatarTab === 'colors' ? '#FFF' : colors.gray[500]}
                      />
                      <Text style={[styles.segmentTabText, avatarTab === 'colors' && styles.segmentTabTextActive]}>
                        {isTr ? "Renkler" : isEs ? "Colores" : "Colors"}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.segmentTab, avatarTab === 'icons' && styles.segmentTabActive]}
                      onPress={() => setAvatarTab('icons')}
                    >
                      <MaterialCommunityIcons
                        name="emoticon-outline"
                        size={16}
                        color={avatarTab === 'icons' ? '#FFF' : colors.gray[500]}
                      />
                      <Text style={[styles.segmentTabText, avatarTab === 'icons' && styles.segmentTabTextActive]}>
                        {isTr ? "İkonlar" : isEs ? "Iconos" : "Icons"}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {/* Content Area */}
                  <View style={styles.avatarContentArea}>
                    {avatarTab === 'colors' ? (
                      <View style={styles.colorTabContent}>
                        {/* Color Category Chips */}
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={styles.categoryChipsContainer}
                        >
                          {Object.entries(AVATAR_COLOR_CATEGORIES).map(([key, cat]) => (
                            <TouchableOpacity
                              key={key}
                              style={[styles.categoryChip, colorCategory === key && styles.categoryChipActive]}
                              onPress={() => setColorCategory(key)}
                            >
                              <View style={[styles.categoryChipDot, { backgroundColor: cat.colors[4] }]} />
                              <Text style={[styles.categoryChipText, colorCategory === key && styles.categoryChipTextActive]}>
                                {isTr ? cat.labelTr : cat.labelEn}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </ScrollView>

                        {/* Color Grid */}
                        <View style={styles.colorGrid}>
                          {getFilteredColors().map(color => {
                            const isSelected = activeColor === color;
                            return (
                              <TouchableOpacity
                                key={color}
                                style={[
                                  styles.colorItem,
                                  { backgroundColor: color },
                                  isSelected && styles.colorItemSelected
                                ]}
                                onPress={() => handleColorSelect(color)}
                                activeOpacity={0.8}
                              >
                                {isSelected && (
                                  <View style={styles.colorCheckmark}>
                                    <Ionicons name="checkmark" size={14} color="#FFF" />
                                  </View>
                                )}
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      </View>
                    ) : (
                      <>
                        {/* Icon Category Chips */}
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={styles.categoryChipsContainer}
                        >
                          {Object.entries(AVATAR_ICON_CATEGORIES).map(([key, cat]) => (
                            <TouchableOpacity
                              key={key}
                              style={[styles.categoryChip, iconCategory === key && styles.categoryChipActive]}
                              onPress={() => setIconCategory(key)}
                            >
                              <MaterialCommunityIcons
                                name={cat.icons[0]}
                                size={14}
                                color={iconCategory === key ? '#FFF' : colors.gray[500]}
                              />
                              <Text style={[styles.categoryChipText, iconCategory === key && styles.categoryChipTextActive]}>
                                {isTr ? cat.labelTr : cat.labelEn}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </ScrollView>

                        {/* Icon Grid */}
                        <FlatList
                          data={getFilteredIcons()}
                          keyExtractor={(item) => item}
                          numColumns={5}
                          showsVerticalScrollIndicator={false}
                          contentContainerStyle={styles.iconGridContainer}
                          columnWrapperStyle={styles.iconGridRow}
                          renderItem={({ item }) => {
                            const isSelected = activeIcon === item;
                            return (
                              <TouchableOpacity
                                style={[
                                  styles.iconItem,
                                  isSelected && { backgroundColor: activeColor + '20', borderColor: activeColor }
                                ]}
                                onPress={() => handleIconSelect(item)}
                                activeOpacity={0.7}
                              >
                                <MaterialCommunityIcons
                                  name={item}
                                  size={24}
                                  color={isSelected ? activeColor : colors.gray[600]}
                                />
                              </TouchableOpacity>
                            );
                          }}
                        />
                      </>
                    )}
                  </View>
                </>
              );
            })()}
          </Animated.View>
        </View>
      </Modal >
      
      <LimitWarningModal
        visible={showLimitModal}
        onClose={() => setShowLimitModal(false)}
        onGoPremium={() => {
          setShowLimitModal(false);
          setShowPaywall(true);
        }}
        stats={usageStats}
        user={{
          ...userProfile,
          familyMembers: familyMembers
        }}
        limitType="family"
      />
      <PaywallModal
        visible={showPaywall}
        onClose={() => setShowPaywall(false)}
      />
    </View >
  );
}

const createStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surface },
  header: { paddingBottom: 20 },
  headerContent: { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingTop: 10, marginBottom: 16 },
  backButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center", marginRight: 12 },
  infoButton: { width: 28, height: 28, borderRadius: 14, backgroundColor: "rgba(255,255,255,0.1)", alignItems: "center", justifyContent: "center", marginRight: 8 },
  headerTitleArea: { flex: 1 },
  headerTitle: { fontSize: 22, fontWeight: "800", color: "#FFF" },
  headerSubtitle: { fontSize: 13, color: "rgba(255,255,255,0.8)", marginTop: 2 },
  profileContainer: { flexDirection: "row", alignItems: "center", backgroundColor: "rgba(255,255,255,0.16)", padding: 12, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(255,255,255,0.32)" },
  avatarBox: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", marginRight: 12 },
  premiumBadge: { position: "absolute", bottom: -2, right: -2, backgroundColor: "#F59E0B", width: 16, height: 16, borderRadius: 8, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.card },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  profileName: { fontSize: 16, fontWeight: "700", color: "#FFF" },
  profileInput: { fontSize: 16, fontWeight: "700", color: "#FFF", borderBottomWidth: 1, borderBottomColor: "#FFF", paddingVertical: 0, height: 24 },
  profileRole: { fontSize: 12, color: "rgba(255,255,255,0.9)" },
  scrollContainer: { flex: 1, marginTop: 20, paddingHorizontal: 20 },
  section: { marginBottom: 26 },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 12 },
  sectionTitle: { flex: 1, minWidth: 0, fontSize: 21, lineHeight: 26, color: colors.text },
  actionButton: {
    flexShrink: 0,
    maxWidth: "55%",
    paddingVertical: 6,
    paddingHorizontal: 12,
    backgroundColor: isDark ? "rgba(255,139,61,0.14)" : "rgba(242,96,12,0.09)",
    borderRadius: Radii.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  actionButtonText: { flexShrink: 1, fontSize: 13, fontWeight: "600", color: colors.primary },

  // Aile profilleri: yatay kayan kartlar. Kaydırma alanı sayfa kenarına taşar, gölge kırpılmasın diye dikey boşluk var.
  memberScroll: { marginHorizontal: -20, marginVertical: -6 },
  memberScrollContent: { gap: 10, paddingHorizontal: 20, paddingVertical: 6 },
  memberCard: {
    width: 104,
    paddingVertical: 14,
    paddingHorizontal: 10,
    backgroundColor: colors.card,
    borderRadius: Radii.card,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.gray[200],
    ...shadow("sm", isDark),
  },
  memberCardActive: {
    borderColor: colors.primary,
    borderWidth: 1.5,
    backgroundColor: isDark ? "rgba(255,139,61,0.12)" : "#FFF6EE",
  },
  memberAvatar: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  memberAvatarActive: { borderWidth: 2, borderColor: colors.card },
  memberName: { fontSize: 13.5, fontWeight: '600', color: colors.text, textAlign: 'center', alignSelf: 'stretch' },
  memberRole: { fontSize: 11, color: colors.textMuted, marginTop: 1, textAlign: 'center', alignSelf: 'stretch' },
  activeIndicator: { position: 'absolute', top: 8, right: 8, backgroundColor: colors.primary, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: colors.card },
  hintRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, paddingLeft: 4 },
  hintText: { flexShrink: 1, fontSize: 11, color: colors.gray[400] },
  clearDietButton: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 14, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: colors.gray[200] },
  clearDietText: { fontSize: 15, fontWeight: '600', color: colors.error },

  // Boş durum kartı
  emptyCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 16,
    backgroundColor: colors.card,
    borderRadius: Radii.card,
    borderWidth: 1,
    borderColor: colors.gray[200],
    ...shadow("sm", isDark),
  },
  emptyIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: isDark ? "rgba(255,139,61,0.14)" : "rgba(242,96,12,0.09)",
  },
  emptyBody: { flex: 1, minWidth: 0 },
  emptyText: { color: colors.textMuted, fontSize: 14, fontWeight: "500" },
  emptyAction: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 4, marginTop: 6, paddingVertical: 2 },
  emptyActionText: { flexShrink: 1, fontSize: 13.5, fontWeight: "700", color: colors.primary },

  // Diyet kartı ve alerjen listesi: beyaz kart, ince kenarlık, 20 köşe, hafif gölge
  novaCard: {
    backgroundColor: colors.card,
    borderRadius: Radii.card,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.gray[200],
    ...shadow("sm", isDark),
  },
  novaHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  novaGroupBadge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: isDark ? "rgba(255,139,61,0.14)" : "rgba(242,96,12,0.09)",
  },
  novaTitleArea: { flex: 1, minWidth: 0 },
  novaTitle: { fontSize: 15, fontWeight: "700", color: colors.text },
  novaShortDesc: { fontSize: 12.5, color: colors.textMuted, marginTop: 2 },
  novaExpandedContent: { marginTop: 14, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.gray[200] },
  groupCard: {
    backgroundColor: colors.card,
    borderRadius: Radii.card,
    borderWidth: 1,
    borderColor: colors.gray[200],
    ...shadow("sm", isDark),
  },
  allergenRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13, paddingHorizontal: 16 },
  allergenRowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.gray[200] },
  allergenBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: isDark ? "rgba(248,113,113,0.16)" : "rgba(239,68,68,0.09)",
  },
  novaDescription: { fontSize: 13, color: colors.gray[700], lineHeight: 20, marginBottom: 12 },

  aiInfoBox: { backgroundColor: colors.gray[50], borderRadius: 12, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: colors.gray[200] },
  aiHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 6, gap: 6 },
  aiTitle: { fontSize: 13, fontWeight: '700', color: colors.secondary },
  aiText: { fontSize: 12, color: colors.gray[600], lineHeight: 18 },
  tipRow: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: isDark ? "rgba(220,38,38,0.15)" : "#FEF2F2", padding: 8, borderRadius: 8 },
  tipText: { fontSize: 12 },

  modalOverlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: "flex-end" },
  modalDismiss: { flex: 1 },
  bottomSheet: { backgroundColor: colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '80%', paddingTop: 12, shadowColor: "#000", shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.1, shadowRadius: 12, elevation: 20 },
  bottomSheetHandle: { width: 40, height: 5, backgroundColor: colors.gray[300], borderRadius: 2.5, alignSelf: 'center', marginBottom: 20 },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 15, borderBottomWidth: 1, borderBottomColor: colors.gray[200] },
  sheetTitle: { fontSize: 18, fontWeight: "700", color: colors.secondary },
  closeButton: { padding: 4, backgroundColor: colors.gray[100], borderRadius: 12 },
  optionItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: colors.gray[200] },
  optionItemSelected: { backgroundColor: colors.gray[50], marginHorizontal: -20, paddingHorizontal: 20 },
  optionTitle: { fontSize: 16, fontWeight: "600", color: colors.secondary, marginBottom: 2 },
  optionDesc: { fontSize: 12, color: colors.gray[500] },
  roleContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  roleChip: { paddingVertical: 8, paddingHorizontal: 16, borderRadius: 20, backgroundColor: colors.gray[100], borderWidth: 1, borderColor: colors.gray[200] },
  roleChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  roleText: { fontSize: 13, fontWeight: '600', color: colors.gray[600] },
  saveButton: { backgroundColor: colors.primary, padding: 16, borderRadius: 16, alignItems: 'center', marginTop: 32, shadowColor: colors.primary, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8 },
  saveButtonText: { color: colors.white, fontWeight: '700', fontSize: 16 },

  // AVATAR SELECTOR STYLES
  modalPreviewContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    backgroundColor: colors.gray[100],
    padding: 12,
    borderRadius: 12
  },
  previewAvatarCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12
  },
  previewTitleText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.gray[800]
  },
  previewSubtitleText: {
    fontSize: 12,
    color: colors.gray[500]
  },
  colorListContainer: {
    gap: 8,
    paddingRight: 16
  },
  colorCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0
  },
  iconGridColumnWrapper: {
    gap: 8
  },
  iconBox: {
    flex: 1,
    aspectRatio: 1,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    maxWidth: '16%',
    borderWidth: 1,
    borderColor: 'transparent'
  },
  // AVATAR MODAL STYLES
  avatarSheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    height: '65%',
    maxHeight: '65%',
  },
  avatarSheetHandle: {
    width: 36,
    height: 4,
    backgroundColor: colors.gray[300],
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 12,
  },
  avatarHeroSection: {
    alignItems: 'center',
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.gray[100],
  },
  avatarHeroCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 6,
  },
  avatarHeroName: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 8,
  },
  randomButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 12,
    backgroundColor: colors.primary + '10',
    borderRadius: 16,
  },
  randomButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary,
  },
  segmentedControl: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 12,
    backgroundColor: colors.gray[100],
    borderRadius: 10,
    padding: 3,
  },
  segmentTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 8,
  },
  segmentTabActive: {
    backgroundColor: colors.primary,
  },
  segmentTabText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.gray[500],
  },
  segmentTabTextActive: {
    color: colors.white,
  },
  avatarContentArea: {
    flex: 1,
    paddingTop: 12,
  },
  colorTabContent: {
    flex: 0,
  },
  categoryChipsContainer: {
    paddingHorizontal: 16,
    gap: 8,
    marginBottom: 10,
    height: 32,
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 32,
    paddingHorizontal: 10,
    backgroundColor: colors.gray[100],
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.gray[200],
  },
  categoryChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  categoryChipDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  categoryChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.gray[600],
    lineHeight: 14,
  },
  categoryChipTextActive: {
    color: colors.white,
  },
  colorGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    gap: 10,
  },
  colorItem: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  colorItemSelected: {
    borderWidth: 3,
    borderColor: colors.white,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 4,
  },
  colorCheckmark: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: isDark ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.3)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconGridContainer: {
    paddingHorizontal: 16,
    paddingBottom: 20,
  },
  iconGridRow: {
    gap: 8,
    marginBottom: 8,
  },
  iconItem: {
    flex: 1,
    aspectRatio: 1,
    maxWidth: '18.5%',
    borderRadius: 12,
    backgroundColor: colors.gray[100],
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  editBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    backgroundColor: colors.secondary,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.card
  },
  headerDraggableArea: {
    paddingBottom: 10,
    backgroundColor: colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  sheetHeaderCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingBottom: 8,
  },
  closeButtonIcon: {
    padding: 6,
    backgroundColor: colors.gray[100],
    borderRadius: 50,
  },

  // Avatar Section
  avatarSection: {
    alignItems: 'center',
    marginBottom: 20,
  },
  avatarEditContainer: {
    position: 'relative',
  },
  avatarDisplayBig: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 5,
  },
  avatarEditBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    backgroundColor: colors.secondary,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.card,
  },
  avatarHintText: {
    fontSize: 12,
    color: colors.gray[400],
    marginTop: 10,
  },

  // Input Groups
  inputGroup: {
    marginBottom: 15,
  },
  labelSmall: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.gray[700],
    marginBottom: 8,
    marginLeft: 4,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.gray[50],
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.gray[200],
    height: 50,
  },
  textInputClean: {
    flex: 1,
    height: '100%',
    paddingHorizontal: 12,
    fontSize: 16,
    color: colors.secondary,
    fontWeight: '500',
  },

  // Role Cards
  roleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.gray[200],
    minWidth: 100,
    justifyContent: 'center',
  },
  roleCardActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary + '10', // 10% tint
  },
  roleCardText: {
    fontSize: 14,
    color: colors.gray[600],
    fontWeight: '500',
  },
  roleCardTextActive: {
    color: colors.primary,
    fontWeight: '700',
  },

  // Life Stage Grid
  lifeStageGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  lifeStageItem: {
    width: '48%',
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.gray[200],
    alignItems: 'center',
  },
  lifeStageText: {
    fontSize: 13,
    color: colors.gray[600],
    textAlign: 'center',
  },

  // Warning Box
  warningBox: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: '#FEF3C7',
    padding: 12,
    borderRadius: 12,
    marginBottom: 10,
  },
  warningText: {
    flex: 1,
    fontSize: 12,
    color: '#92400E',
    lineHeight: 18,
  },

  // Footer Buttons
  modalFooter: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 16,
    borderTopWidth: 1,
    borderTopColor: colors.gray[100],
    backgroundColor: colors.card,
    gap: 12,
  },
  buttonDelete: {
    width: 50,
    height: 50,
    borderRadius: 14,
    backgroundColor: '#FEF2F2',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  buttonSave: {
    flex: 1,
    height: 50,
    backgroundColor: colors.primary,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  buttonDisabled: {
    backgroundColor: colors.gray[300],
    shadowOpacity: 0,
    elevation: 0,
  },
  buttonSaveText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFF',
  },
});




