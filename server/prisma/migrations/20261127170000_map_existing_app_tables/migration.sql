DO $$
DECLARE
  legacy_table text;
  has_rows boolean;
BEGIN
  FOREACH legacy_table IN ARRAY ARRAY[
    'Profile',
    'Wedding',
    'Guest',
    'Memory',
    'SignBoardWish'
  ] LOOP
    IF to_regclass(format('public.%I', legacy_table)) IS NOT NULL THEN
      EXECUTE format(
        'SELECT EXISTS (SELECT 1 FROM public.%I LIMIT 1)',
        legacy_table
      ) INTO has_rows;
      IF has_rows THEN
        RAISE EXCEPTION
          'Refusing to remove populated legacy table public.%. Export or reconcile its rows before retrying.',
          legacy_table;
      END IF;
    END IF;
  END LOOP;
END $$;

CREATE TABLE IF NOT EXISTS public.profiles (
  id text PRIMARY KEY,
  role text,
  profile_image text,
  created_at timestamp DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  CONSTRAINT profiles_role_check CHECK (role = ANY (ARRAY['groom'::text, 'bride'::text]))
);

CREATE TABLE IF NOT EXISTS public.weddings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text,
  groom_name text NOT NULL,
  bride_name text NOT NULL,
  wedding_name text NOT NULL,
  wedding_date date NOT NULL,
  venue_name text,
  venue_place_id text,
  venue_lat double precision,
  venue_lng double precision,
  venue_map_image text,
  created_at timestamp with time zone DEFAULT now(),
  cover_image_url text,
  thank_you_text text DEFAULT 'Thank you for celebrating with us on our special day! Your presence and warm wishes mean the world to us.',
  updated_at timestamp with time zone DEFAULT now(),
  CONSTRAINT weddings_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.guests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  guest_name text NOT NULL,
  phone_number text,
  guest_photo_url text,
  created_at timestamp with time zone DEFAULT now(),
  is_arrived boolean DEFAULT false,
  arrival_time timestamp with time zone,
  qr_code_data text CONSTRAINT guests_qr_code_data_key UNIQUE,
  invitation_token text CONSTRAINT guests_invitation_token_key UNIQUE,
  invitation_sent boolean DEFAULT false,
  invitation_expiry timestamp with time zone,
  guest_access boolean DEFAULT false,
  updated_at timestamp with time zone
);

CREATE TABLE IF NOT EXISTS public.memories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guest_id uuid,
  image_url text NOT NULL,
  caption text,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  CONSTRAINT memories_guest_id_fkey
    FOREIGN KEY (guest_id) REFERENCES public.guests(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.sign_board_wishes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guest_id uuid NOT NULL,
  message text NOT NULL,
  image_url text,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  CONSTRAINT sign_board_wishes_guest_id_fkey
    FOREIGN KEY (guest_id) REFERENCES public.guests(id) ON DELETE CASCADE
);

DROP TABLE IF EXISTS public."SignBoardWish";
DROP TABLE IF EXISTS public."Memory";
DROP TABLE IF EXISTS public."Guest";
DROP TABLE IF EXISTS public."Wedding";
DROP TABLE IF EXISTS public."Profile";
