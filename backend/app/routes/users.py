from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db_session
from app.core.deps import get_current_admin, get_current_user
from app.models.user import User
from app.schemas.user import BrandingUpdate, UserOut, UserUpdate
from app.services.branding import (
    LOGO_MAX_BYTES,
    delete_branding_logo,
    detect_image_extension,
    logo_media_type,
    logo_relative_path,
    resolve_logo_path,
    save_branding_logo,
)

router = APIRouter(prefix="/users", tags=["users"])


@router.get("/me", response_model=UserOut)
async def get_me(current_user: User = Depends(get_current_user)) -> UserOut:
    return UserOut.model_validate(current_user)


@router.put("/me", response_model=UserOut)
async def update_me(
    payload: UserUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> UserOut:
    updates = payload.model_dump(exclude_unset=True)
    for field, value in updates.items():
        setattr(current_user, field, value)
    await db.commit()
    await db.refresh(current_user)
    return UserOut.model_validate(current_user)


@router.put("/me/branding", response_model=UserOut)
async def update_branding(
    payload: BrandingUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> UserOut:
    updates = payload.model_dump(exclude_unset=True)
    for field, value in updates.items():
        setattr(current_user, field, value)
    await db.commit()
    await db.refresh(current_user)
    return UserOut.model_validate(current_user)


@router.post("/me/logo", response_model=UserOut)
async def upload_logo(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> UserOut:
    data = await file.read(LOGO_MAX_BYTES + 1)
    if not data:
        raise HTTPException(status_code=422, detail="Uploaded logo is empty")
    if len(data) > LOGO_MAX_BYTES:
        raise HTTPException(
            status_code=422,
            detail="Logo must be 2MB or smaller",
        )

    extension = detect_image_extension(data)
    if extension is None:
        raise HTTPException(
            status_code=422,
            detail="Logo must be a PNG or JPEG image",
        )

    try:
        save_branding_logo(current_user.id, data, extension)
    except OSError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not save the logo. Please try again.",
        ) from exc

    current_user.letterhead_logo_url = logo_relative_path(current_user.id, extension)
    await db.commit()
    await db.refresh(current_user)
    return UserOut.model_validate(current_user)


@router.get("/me/logo")
async def get_logo(current_user: User = Depends(get_current_user)) -> FileResponse:
    path = resolve_logo_path(current_user)
    if path is None:
        raise HTTPException(status_code=404, detail="No logo has been uploaded")
    return FileResponse(
        path=path,
        media_type=logo_media_type(path),
        filename=path.name,
    )


@router.delete("/me/logo", response_model=UserOut)
async def delete_logo(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> UserOut:
    current_user.letterhead_logo_url = None
    await db.commit()
    await db.refresh(current_user)
    delete_branding_logo(current_user.id)
    return UserOut.model_validate(current_user)


@router.get("", response_model=list[UserOut])
async def list_users(
    db: AsyncSession = Depends(get_db_session),
    _: User = Depends(get_current_admin),
) -> list[UserOut]:
    result = await db.scalars(select(User).order_by(User.created_at))
    return [UserOut.model_validate(u) for u in result]
