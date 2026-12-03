"use client";

import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Box,
  Button,
  CircularProgress,
  FormControlLabel,
  Stack,
  Switch,
} from "@mui/material";
import TextInputComponent from "@/components/MUI/ControlMUItextField";
import LanguageTabs from "@/components/LanguageTabs";
import { ImageInput } from "@/components/MUI/ImageInput";
import { createCategory, updateCategory } from "@/backend-api/categories/mutations";
import { CATEGORIES_QUERY_KEY } from "@/backend-api/categories/hooks";
import { Category } from "@/backend-api/categories/types";
import { LocalizedField } from "@/backend-api/globalTypes";
import { getBackendUri, handleCompression } from "@/utils/helperFunctions";
import SlugField from "@/components/MUI/SlugField";
import { cleanSlug } from "@/lib/slug";
import { useContentLanguages, useSeedSingleLanguage } from "@/lib/useContentLanguages";

type CategoryFormValues = {
  image: File | string | null;
  name: LocalizedField;
  description: LocalizedField;
  slug: string;
  isActive: boolean;
  order: number;
  googleProductCategory: string;
};

interface CategoryFormProps {
  defaultData?: Category;
}

const CategoryForm = ({ defaultData }: CategoryFormProps) => {
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();

  const isEditing = !!defaultData;

  const content = useContentLanguages();

  const { control, handleSubmit, register, watch, setValue, getValues, formState: { errors } } =
    useForm<CategoryFormValues>({
      defaultValues: {
        image: defaultData?.image ? getBackendUri(defaultData.image) : "",
        name: { ar: defaultData?.name?.ar ?? "", en: defaultData?.name?.en ?? "", es: defaultData?.name?.es ?? "" },
        description: { ar: defaultData?.description?.ar ?? "", en: defaultData?.description?.en ?? "", es: defaultData?.description?.es ?? "" },
        slug: defaultData?.slug ?? "",
        isActive: defaultData?.isActive ?? true,
        order: defaultData?.order ?? 0,
        googleProductCategory: defaultData?.googleProductCategory ?? "",
      },
    });

  useSeedSingleLanguage(content.single, ["name", "description"], getValues, setValue);

  const isActiveValue = watch("isActive");

  const mutation = useMutation({
    mutationFn: async (data: CategoryFormValues) => {
      const formData = new FormData();

      if (data.image instanceof File) {
        const compressed = await handleCompression(data.image);
        if (compressed) formData.append("image", compressed);
      }

      const name = content.fill(data.name);
      const description = content.fill(data.description);
      if (name.ar) formData.append("name[ar]", name.ar);
      if (name.en) formData.append("name[en]", name.en);
      if (name.es) formData.append("name[es]", name.es);
      if (description.ar) formData.append("description[ar]", description.ar);
      if (description.en) formData.append("description[en]", description.en);
      if (description.es) formData.append("description[es]", description.es);
      if (cleanSlug(data.slug)) formData.append("slug", cleanSlug(data.slug));
      formData.append("isActive", String(data.isActive));
      formData.append("order", String(data.order));
      // Sent empty on edit too, so clearing the field clears it.
      if (data.googleProductCategory || isEditing) {
        formData.append("googleProductCategory", data.googleProductCategory.trim());
      }

      if (isEditing) {
        return updateCategory({ id: defaultData._id, data: formData });
      }
      return createCategory(formData);
    },
    onSuccess: () => {
      toast.success(t("saveSuccessfully"));
      queryClient.invalidateQueries({ queryKey: [CATEGORIES_QUERY_KEY] });
      router.back();
    },
    onError: () => {
      toast.error(t("somethingWentWrong"));
    },
  });

  const tabHasError = (lang: string) =>
    ["name", "description"].some((field) => !!(errors as any)[field]?.[lang]);

  return (
    <Box component="form" onSubmit={handleSubmit((data) => mutation.mutate(data))}>
      <Stack spacing={3}>
        <ImageInput
          name="image"
          control={control as any}
          imagePath={defaultData?.image ? getBackendUri(defaultData.image) : ""}
        />

        <FormControlLabel
          control={
            <Switch
              checked={isActiveValue}
              {...register("isActive")}
              onChange={(e) => setValue("isActive", e.target.checked)}
            />
          }
          label={t("active")}
        />

        <LanguageTabs hasError={tabHasError} languages={content.languages}>
          {(lang) => (
            <>
              <TextInputComponent name={`name.${lang}`} label={t("name")} control={control} required />
              <TextInputComponent name={`description.${lang}`} label={t("description")} control={control} multiline rows={3} />
            </>
          )}
        </LanguageTabs>

        <SlugField name="slug" control={control} />
        <TextInputComponent name="order" label={t("order")} control={control} type="number" />
        <TextInputComponent
          name="googleProductCategory"
          label={t("googleProductCategory")}
          control={control}
          helperText={t("googleProductCategoryHint")}
        />

        <Button
          type="submit"
          variant="contained"
          size="large"
          disabled={mutation.isPending}
          startIcon={mutation.isPending ? <CircularProgress size={20} /> : null}
        >
          {t("save")}
        </Button>
      </Stack>
    </Box>
  );
};

export default CategoryForm;
